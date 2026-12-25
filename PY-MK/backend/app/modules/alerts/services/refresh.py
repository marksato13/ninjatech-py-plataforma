"""Barrido de estados manual y nocturno. Cada empresa conserva su propia transacción."""
import json
import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.time_utils import utcnow
from app.db.models.audit_log import AuditLog
from app.db.models.device import Device
from app.db.models.integration import Integration
from app.db.models.organization import Organization
from app.db.models.security_review import SecurityReview
from app.db.session import SessionLocal
from app.modules.alerts.schemas import AlertRefreshResult
from app.modules.alerts.services.schedule import LIMA
from app.modules.alerts.services.threshold_service import get_alert_thresholds
from app.modules.audit.services.audit_service import AuditService

logger = logging.getLogger(__name__)
SCHEDULED = "alerts.refresh.scheduled"
INACTIVE = ("retired", "inactive", "decommissioned")


def refresh_organization(
    db: Session, org_id: int, actor_id: int | None, *, now: datetime | None = None,
) -> AlertRefreshResult:
    """Las fechas de licencia son de Lima. Los instantes de revisión se guardan en UTC."""
    instant = now or utcnow()
    today = instant.replace(tzinfo=UTC).astimezone(LIMA).date()
    cutoff = instant - timedelta(days=get_alert_thresholds(db, org_id).no_review_days)
    expired = db.execute(
        update(Integration).where(
            Integration.organization_id == org_id,
            Integration.license_expires_at < today,
            Integration.status.notin_((*INACTIVE, "risk")),
        ).values(status="risk").execution_options(synchronize_session=False)
    ).rowcount
    reviewed = select(SecurityReview.id).where(
        SecurityReview.organization_id == org_id,
        SecurityReview.integration_id == Integration.id,
        SecurityReview.executed_at.between(cutoff, instant),
    ).correlate(Integration).exists()
    stale = select(Integration.id).where(
        Integration.organization_id == org_id, Integration.status.notin_(INACTIVE), ~reviewed,
    )
    pending = db.execute(
        update(Device).where(
            Device.organization_id == org_id,
            Device.integration_id.in_(stale),
            Device.status.notin_((*INACTIVE, "pending_review")),
        ).values(status="pending_review").execution_options(synchronize_session=False)
    ).rowcount
    result = AlertRefreshResult(
        integrations_marked_risk=expired, devices_marked_pending_review=pending,
    )
    # AuditService confirma los estados y su registro en el mismo commit.
    scheduled = actor_id is None
    AuditService(db).record(
        org_id, SCHEDULED if scheduled else "alerts.refresh", "alerts",
        today.isoformat() if scheduled else f"integrations:{expired},devices:{pending}",
        actor_id, metadata_json=json.dumps(result.model_dump(), sort_keys=True),
    )
    return result


def refresh_active_organizations(*, session_factory=SessionLocal) -> int:
    """El bloqueo por empresa evita ejecutar dos veces el mismo día en PostgreSQL."""
    with session_factory() as db:
        ids = db.scalars(select(Organization.id).where(
            Organization.status == "active"
        ).order_by(Organization.id)).all()
    completed = 0
    for org_id in ids:
        try:
            with session_factory() as db:
                active = db.scalar(select(Organization.id).where(
                    Organization.id == org_id, Organization.status == "active",
                ).with_for_update())
                if active is None:
                    continue
                now = utcnow()
                day = now.replace(tzinfo=UTC).astimezone(LIMA).date().isoformat()
                if db.scalar(select(AuditLog.id).where(
                    AuditLog.organization_id == org_id, AuditLog.action == SCHEDULED,
                    AuditLog.entity_id == day,
                ).limit(1)) is not None:
                    continue
                refresh_organization(db, org_id, None, now=now)
                completed += 1
        except Exception:
            # Cerrar la sesión revierte el lote fallido. Las demás empresas continúan.
            logger.error("Barrido diario incompleto para la organización %s.", org_id)
    return completed
