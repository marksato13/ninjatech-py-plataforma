from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.db.models.organization_alert_threshold import OrganizationAlertThreshold
from app.modules.alerts.schemas import AlertThresholds, AlertThresholdsUpdate
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser

DEFAULT_OVERDUE_DAYS = 7
DEFAULT_NO_REVIEW_DAYS = 30


@dataclass(frozen=True)
class AlertThresholdValues:
    overdue_days: int = DEFAULT_OVERDUE_DAYS
    no_review_days: int = DEFAULT_NO_REVIEW_DAYS


def get_alert_thresholds(db: Session, organization_id: int) -> AlertThresholdValues:
    configured = db.get(OrganizationAlertThreshold, organization_id)
    if configured is None:
        return AlertThresholdValues()
    return AlertThresholdValues(
        overdue_days=configured.overdue_days,
        no_review_days=configured.no_review_days,
    )


def update_alert_thresholds(db: Session, current_user: CurrentUser, payload: AlertThresholdsUpdate) -> AlertThresholds:
    org_id = current_user.organization_id
    configured = db.get(OrganizationAlertThreshold, org_id)
    if configured is None:
        configured = OrganizationAlertThreshold(organization_id=org_id)
    configured.overdue_days = payload.overdue_days
    configured.no_review_days = payload.no_review_days
    db.add(configured)
    db.commit()
    db.refresh(configured)
    AuditService(db).record(
        org_id,
        "alerts.thresholds.update",
        "organization_alert_thresholds",
        str(org_id),
        current_user.id,
        metadata_json=(
            f'{{"overdue_days":{configured.overdue_days},'
            f'"no_review_days":{configured.no_review_days}}}'
        ),
    )
    return AlertThresholds(
        overdue_days=configured.overdue_days,
        no_review_days=configured.no_review_days,
    )
