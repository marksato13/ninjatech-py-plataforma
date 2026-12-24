import asyncio
import logging
from datetime import date, datetime, timedelta

from app.common.alcance import clientes_visibles, condicion_equipos, limitar
from app.core.time_utils import utcnow

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, aliased
from starlette.concurrency import run_in_threadpool

from app.common.accesos import de_persona
from app.common.filtro_lineas import aplicar as aplicar_lineas, solo_personas
from app.common.modulos_persona import apagados, permite_destino
from app.core.modulos import POR_ALERTA
from app.common.deps.auth import CurrentUser, get_current_user, require_roles
from app.common.deps.database import get_db, turno_de_base
from app.db.models.client import Client
from app.db.models.client_site import ClientSite
from app.db.models.risk import Risk
from app.db.models.device import Device
from app.db.models.enums import (
    CertificationStatus, FindingSeverity, FindingStatus, RoleCode, SkillStatus, TicketStatus, UserStatus,
)
from app.db.models.integration import Integration
from app.db.models.organization_alert_threshold import OrganizationAlertThreshold
from app.db.models.security_review import ReviewFinding, ReviewRecommendation, SecurityReview
from app.db.models.skill import Skill
from app.db.models.support_ticket import SupportTicket
from app.db.models.user_skill import UserSkill
from app.db.models.user import User
from app.db.models.user_certification import UserCertification
from app.db.models.work_order import Quote, WorkOrder, WorkRequest
from app.db.session import SessionLocal
from app.modules.device_catalog.renewal import renewal_items
from app.modules.alerts.schemas import (
    AlertItem,
    AlertRefreshResult,
    AlertThresholds,
    AlertThresholdsUpdate,
)
from app.modules.alerts.services import get_alert_thresholds
from app.modules.alerts.services.refresh import INACTIVE, refresh_organization
from app.modules.audit.services.audit_service import AuditService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/alerts", tags=["alerts"])


def read_alert_thresholds(
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> AlertThresholds:
    thresholds = get_alert_thresholds(db, current_user.organization_id)
    return AlertThresholds(**thresholds.__dict__)


def update_alert_thresholds(
    payload: AlertThresholdsUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> AlertThresholds:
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


router.add_api_route(
    "/thresholds", read_alert_thresholds, methods=["GET"], response_model=AlertThresholds
)
router.add_api_route(
    "/thresholds", update_alert_thresholds, methods=["PUT"], response_model=AlertThresholds
)


# ---------------------------------------------------------------------------
# 8.1 — GET /alerts/active
# ---------------------------------------------------------------------------

def compute_active_alerts(
    db: Session, user: CurrentUser, client_id: int | None = None
) -> list[AlertItem]:
    """Recalcula el conjunto de alertas activas de una organización, dentro del alcance del usuario.

    Compartido por GET /alerts/active y el WebSocket de push (02-P-05) --
    una sola fuente de verdad para el motor derivado, sin tabla.
    """
    org_id = user.organization_id
    now = utcnow()
    alerts: list[AlertItem] = []
    thresholds = get_alert_thresholds(db, org_id)

    alerts.extend(_license_expired_alerts(db, user, client_id, now))
    alerts.extend(_critical_finding_alerts(db, user, client_id, now))
    alerts.extend(_device_alerts(db, user, client_id, now))
    alerts.extend(
        _ticket_overdue_alerts(
            db, user, client_id, now, thresholds.overdue_days
        )
    )

    alerts.extend(_work_alerts(db, user, client_id, (now - timedelta(hours=5)).date()))
    alerts.extend(_risk_review_alerts(db, user, client_id, (now - timedelta(hours=5)).date()))
    if client_id is None and de_persona(db, user).modulos["training"].level in ("read", "write"):
        alerts.extend(_certificate_alerts(db, user, now))
        alerts.extend(_review_alerts(db, user, now))
    sin_acceso = apagados(db, user)
    if not {"devices", "catalog-devices"} & sin_acceso and user.role in (
        RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value,
    ):
        today = (now - timedelta(hours=5)).date()
        for item in renewal_items(db, user, client_id, today, alerts_only=True):
            action = "alcanzó" if item.status == "expired" else "alcanzará"
            alerts.append(AlertItem(
                type=f"device_eol_{item.status}",
                severity="warning",
                entity_type="device",
                entity_id=item.device_id,
                message=f"El modelo de '{item.hostname}' {action} el fin de vida el {item.eol_date:%d/%m/%Y}.",
                created_at=now,
            ))
    alerts = [a for a in alerts if POR_ALERTA.get(a.entity_type) not in sin_acceso]

    # Ordenar: critical primero, luego warning, luego info
    _order = {"critical": 0, "warning": 1, "info": 2}
    alerts.sort(key=lambda a: _order.get(a.severity, 9))
    return alerts


def _review_alerts(db: Session, user: CurrentUser, now: datetime) -> list[AlertItem]:
    """17-P-06. Solo la última resolución de cada declaración propia, durante siete días."""
    staff = (RoleCode.SUPER_ADMIN, RoleCode.ADMIN, RoleCode.COLLABORATOR)
    if user.role not in staff:
        return []
    alerts = []
    for model, status, name, entity, kind, title in (
        (UserSkill, SkillStatus, Skill.name, "user_skill", "skill_reviewed", "Habilidad"),
        (UserCertification, CertificationStatus, UserCertification.name,
         "user_certification", "certification_reviewed", "Certificación"),
    ):
        stmt = (
            select(model.id, model.status, model.verified_at, name)
            .select_from(model)
            .join(User, User.id == model.user_id)
            .where(
                model.user_id == user.id, User.organization_id == user.organization_id,
                User.is_active.is_(True), User.status == UserStatus.ACTIVE, User.role_code.in_(staff),
                model.status.in_((status.APPROVED, status.REJECTED)),
                model.verified_by.is_not(None), model.verified_at > now - timedelta(days=7),
                model.verified_at <= now,
            )
        )
        if model is UserSkill:
            stmt = stmt.join(Skill, Skill.id == UserSkill.skill_id)
        for item_id, result, reviewed_at, label in db.execute(stmt):
            decision = "aprobada" if result == status.APPROVED else "rechazada"
            alerts.append(AlertItem(
                type=kind, entity_type=entity, entity_id=item_id, severity="info",
                message=f"{title} {decision} · {label}", created_at=reviewed_at,
            ))
    return sorted(alerts, key=lambda a: (a.created_at, a.entity_id), reverse=True)


def _certificate_alerts(db: Session, user: CurrentUser, now: datetime) -> list[AlertItem]:
    """Misma ventana que Formación (días completos restantes de 0 a 60)."""
    cert = UserCertification
    newer = aliased(UserCertification)
    # Una renovación aprobada sustituye al documento anterior de la misma persona y emisor.
    renewed = select(newer.id).where(
        newer.user_id == cert.user_id, newer.name == cert.name,
        newer.issuer.is_not_distinct_from(cert.issuer),
        newer.status == CertificationStatus.APPROVED,
        or_(newer.expires_at > cert.expires_at,
            (newer.expires_at.is_(None) & (newer.id > cert.id)),
            ((newer.expires_at == cert.expires_at) & (newer.id > cert.id))),
    ).correlate(cert).exists()
    stmt = (
        select(cert.id, cert.name, cert.expires_at, User.full_name)
        .join(User, User.id == cert.user_id)
        .where(
            User.organization_id == user.organization_id, User.is_active.is_(True),
            User.status == UserStatus.ACTIVE,
            User.role_code.in_([RoleCode.SUPER_ADMIN, RoleCode.ADMIN, RoleCode.COLLABORATOR]),
            cert.status == CertificationStatus.APPROVED, cert.expires_at >= now,
            cert.expires_at < now + timedelta(days=61), ~renewed,
        )
        .order_by(cert.expires_at, cert.id)
    )
    if user.role == RoleCode.COLLABORATOR.value:
        stmt = stmt.where(cert.user_id == user.id)
    elif user.role not in (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value):
        return []
    alerts = []
    for cid, name, expiry, person in db.execute(solo_personas(db, stmt, cert.user_id)):
        days = (expiry - now).days
        when = "en menos de un día" if days == 0 else f"en {days} día" + ("s" if days != 1 else "")
        alerts.append(AlertItem(
            type="certification_expiring", entity_type="user_certification", entity_id=cid,
            severity="warning", message=f"{person} · {name} vence {when}", created_at=now,
        ))
    return alerts


def _work_alerts(db: Session, user: CurrentUser, client_id: int | None, today: date) -> list[AlertItem]:
    """La solicitud aporta la línea visible. Los avisos desaparecen al resolver la causa."""
    org = user.organization_id
    alerts = []
    scope = [WorkRequest.organization_id == org, Quote.organization_id == org]
    if client_id is not None:
        scope.append(WorkRequest.client_id == client_id)
    if permite_destino(db, user, "quotes"):
        stmt = (select(Quote, WorkRequest.line_id)
                .join(WorkRequest, WorkRequest.id == Quote.request_id)
                .where(*scope, Quote.status == "sent",
                       Quote.valid_until.between(today, today + timedelta(days=7)))
                .order_by(Quote.valid_until, Quote.id))
        for quote, line in db.execute(stmt):
            when = "hoy" if quote.valid_until == today else f"el {quote.valid_until:%d/%m/%Y}"
            alerts.append(AlertItem(type="quote_expiring", severity="warning",
                                    entity_type="quote", entity_id=quote.id, line_id=line,
                                    message=f"La cotización {quote.number} vence {when}.",
                                    created_at=quote.sent_at or quote.created_at))
    if permite_destino(db, user, "work-orders"):
        stmt = (select(WorkOrder, WorkRequest.line_id).select_from(WorkOrder)
                .join(Quote, Quote.id == WorkOrder.quote_id)
                .join(WorkRequest, WorkRequest.id == Quote.request_id)
                .where(*scope, WorkOrder.organization_id == org, WorkOrder.client_id == WorkRequest.client_id,
                       WorkOrder.status == "pending_assignment", WorkOrder.assigned_to.is_(None))
                .order_by(WorkOrder.id))
        for order, line in db.execute(stmt):
            alerts.append(AlertItem(type="order_unassigned", severity="warning",
                                    entity_type="work_order", entity_id=order.id, line_id=line,
                                    message=f"Orden {order.number} sin responsable.", created_at=order.created_at))
    return alerts


def _risk_review_alerts(db: Session, user: CurrentUser, client_id: int | None, today: date) -> list[AlertItem]:
    """25-P3 · regla 4: riesgo abierto cuya fecha de revisión ya pasó (día de Lima)."""
    if user.role not in (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value):
        return []
    if not permite_destino(db, user, "risks"):
        return []
    stmt = (select(Risk).join(Client, Client.id == Risk.client_id)
            .where(Client.id.in_(clientes_visibles(user)), Risk.review_date.is_not(None),
                   Risk.review_date < today, Risk.status != "closed")
            .order_by(Risk.review_date, Risk.id))
    if client_id is not None:
        stmt = stmt.where(Risk.client_id == client_id)
    return [
        AlertItem(type="risk_review_overdue", severity="warning", entity_type="risk", entity_id=risk.id,
                  message=f"La revisión del riesgo «{risk.title}» venció el {risk.review_date:%d/%m/%Y}.",
                  created_at=datetime.combine(risk.review_date, datetime.min.time()))
        for risk in db.scalars(stmt)
    ]


@router.get("/active", response_model=list[AlertItem])
def get_active_alerts(
    client_id: int | None = None,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[AlertItem]:
    return compute_active_alerts(db, current_user, client_id)


# ---------------------------------------------------------------------------
# 8.2 — POST /alerts/refresh
# ---------------------------------------------------------------------------

@router.post("/refresh", response_model=AlertRefreshResult)
def refresh_alerts(
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> AlertRefreshResult:
    """Aplica los umbrales de esta organización y registra quién solicitó el barrido."""
    return refresh_organization(db, current_user.organization_id, current_user.id)


# ---------------------------------------------------------------------------
# 02-P-05 — WebSocket de push para alertas críticas
# ---------------------------------------------------------------------------

_WS_POLL_SECONDS = 12
_WS_AUTH_SECONDS = 5
_ALLOWED_WS_ROLES = {
    RoleCode.SUPER_ADMIN.value,
    RoleCode.ADMIN.value,
    RoleCode.COLLABORATOR.value,
}


def _resolve_ws_user(token: str) -> CurrentUser | None:
    """Valida con get_current_user(), la misma regla que las rutas HTTP."""
    db = SessionLocal()
    try:
        user = get_current_user(token=token, db=db)
    except HTTPException:
        return None
    finally:
        db.close()
    return user if user.role in _ALLOWED_WS_ROLES else None


async def _usuario_del_token(token: str) -> CurrentUser | None:
    async with turno_de_base():
        return await run_in_threadpool(_resolve_ws_user, token)


async def _recibir_token(websocket: WebSocket) -> str | None:
    """Primer mensaje: {"type": "auth", "token": "..."}.

    El token no va en la URL porque las URLs quedan en registros e historiales.
    """
    try:
        mensaje = await asyncio.wait_for(websocket.receive_json(), _WS_AUTH_SECONDS)
    except (TimeoutError, ValueError, KeyError):
        return None
    if not isinstance(mensaje, dict) or mensaje.get("type") != "auth":
        return None
    token = mensaje.get("token")
    return token if isinstance(token, str) and token else None


def _alert_signature(alerts: list[AlertItem]) -> tuple:
    # created_at cambia en cada recálculo aunque nada haya cambiado
    # realmente -- se excluye de la firma para no emitir de más.
    return tuple(
        (a.type, a.entity_type, a.entity_id, a.severity, a.message) for a in alerts
    )


@router.websocket("/ws")
async def alerts_websocket(websocket: WebSocket, client_id: int | None = None):
    await websocket.accept()
    try:
        token = await _recibir_token(websocket)
    except WebSocketDisconnect:
        return
    current_user = await _usuario_del_token(token) if token else None
    if not current_user:
        await websocket.close(code=4401)
        return

    last_signature: tuple | None = None
    try:
        while True:
            async with turno_de_base():
                db = SessionLocal()
                try:
                    # Cada vuelta abre otra sesión: el límite se vuelve a calcular.
                    await run_in_threadpool(aplicar_lineas, db, current_user)
                    alerts = await run_in_threadpool(
                        compute_active_alerts, db, current_user, client_id
                    )
                finally:
                    db.close()

            signature = _alert_signature(alerts)
            if signature != last_signature:
                last_signature = signature
                await websocket.send_json(
                    {"type": "alerts", "data": [a.model_dump(mode="json") for a in alerts]}
                )
            await asyncio.sleep(_WS_POLL_SECONDS)
            # La sesión pudo cerrarse (contraseña nueva, cuenta desactivada).
            current_user = await _usuario_del_token(token)
            if not current_user:
                await websocket.close(code=4401)
                return
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("Error en /alerts/ws, cerrando conexión")
        try:
            await websocket.close(code=1011)
        except RuntimeError:
            pass


# ---------------------------------------------------------------------------
# Helpers privados
# ---------------------------------------------------------------------------

def _license_expired_alerts(
    db: Session,
    user: CurrentUser,
    client_id: int | None,
    now: datetime,
) -> list[AlertItem]:
    today = (now - timedelta(hours=5)).date()
    stmt = select(Integration).where(
        Integration.organization_id == user.organization_id,
        Integration.license_expires_at.isnot(None),
        Integration.license_expires_at < today,
    )
    stmt = limitar(stmt, user, Integration.client_id)
    if client_id:
        stmt = stmt.where(Integration.client_id == client_id)

    alerts = []
    for i in db.scalars(stmt).all():
        days_ago = (today - i.license_expires_at).days
        alerts.append(AlertItem(
            type="license_expired",
            severity="critical",
            entity_type="integration",
            entity_id=i.id,
            message=f"Consola '{i.name}' con licencia vencida hace {days_ago} día(s) ({i.license_expires_at})",
            created_at=now,
        ))
    return alerts


def _critical_finding_alerts(
    db: Session,
    user: CurrentUser,
    client_id: int | None,
    now: datetime,
) -> list[AlertItem]:
    # Hallazgos críticos/altos abiertos
    stmt = (
        select(ReviewFinding)
        .join(SecurityReview, ReviewFinding.review_id == SecurityReview.id)
        .where(
            SecurityReview.organization_id == user.organization_id,
            ReviewFinding.severity.in_([FindingSeverity.CRITICAL, FindingSeverity.HIGH]),
            ReviewFinding.status == FindingStatus.OPEN,
        )
    )
    stmt = limitar(stmt, user, SecurityReview.client_id)
    if client_id:
        stmt = stmt.where(SecurityReview.client_id == client_id)

    findings = db.scalars(stmt).all()
    if not findings:
        return []

    # Finding_ids que ya tienen ticket asociado
    finding_ids = [f.id for f in findings]
    ticketed: set[int] = set(
        db.scalars(
            select(SupportTicket.finding_id).where(
                SupportTicket.finding_id.in_(finding_ids)
            )
        ).all()
    )
    # Finding_ids que ya tienen recomendación asociada
    recommended: set[int] = set(
        db.scalars(
            select(ReviewRecommendation.finding_id).where(
                ReviewRecommendation.finding_id.in_(finding_ids)
            )
        ).all()
    )

    alerts = []
    for f in findings:
        if f.id not in ticketed and f.id not in recommended:
            sev_label = str(f.severity).upper()
            alerts.append(AlertItem(
                type="critical_finding_open",
                severity="critical" if str(f.severity) == FindingSeverity.CRITICAL else "warning",
                entity_type="review_finding",
                entity_id=f.id,
                message=f"[{sev_label}] Hallazgo '{f.title}' sin ticket ni recomendación asociada",
                created_at=now,
            ))
    return alerts


def _device_alerts(
    db: Session,
    user: CurrentUser,
    client_id: int | None,
    now: datetime,
) -> list[AlertItem]:
    # 18-P-04 y 18-P-05 comparten el alcance de inventario. La garantía cubre
    # todo el último día del contrato en Lima (UTC-5).
    today = (now - timedelta(hours=5)).date()
    stmt = (
        select(Device)
        .outerjoin(Integration, Device.integration_id == Integration.id)
        .outerjoin(ClientSite, Device.site_id == ClientSite.id)
        .where(
            or_(
                (Device.status == "offline") & (Device.criticality == "critical"),
                Device.status.notin_(INACTIVE) & (Device.warranty_expires_at < today),
            ),
            condicion_equipos(user),
        )
    )
    if client_id is not None:
        stmt = stmt.where(
            or_(
                Integration.client_id == client_id,
                ClientSite.client_id == client_id,
            )
        )

    alerts = []
    for d in db.scalars(stmt).all():
        if d.status == "offline" and d.criticality == "critical":
            alerts.append(AlertItem(
                type="critical_device_offline",
                severity="critical",
                entity_type="device",
                entity_id=d.id,
                message=f"Dispositivo crítico '{d.hostname}' está offline",
                created_at=now,
            ))
        if d.status not in INACTIVE and d.warranty_expires_at is not None and d.warranty_expires_at < today:
            alerts.append(AlertItem(
                type="warranty_expired",
                severity="warning",
                entity_type="device",
                entity_id=d.id,
                message=f"La garantía de '{d.hostname}' venció el {d.warranty_expires_at:%d/%m/%Y}.",
                created_at=now,
            ))
    return alerts


def _ticket_overdue_alerts(
    db: Session,
    user: CurrentUser,
    client_id: int | None,
    now: datetime,
    overdue_days: int,
) -> list[AlertItem]:
    cutoff = utcnow() - timedelta(days=overdue_days)
    stmt = select(SupportTicket).where(
        SupportTicket.organization_id == user.organization_id,
        SupportTicket.status.in_([TicketStatus.OPEN, TicketStatus.IN_PROGRESS]),
        SupportTicket.opened_at < cutoff,
    )
    stmt = limitar(stmt, user, SupportTicket.client_id)
    if client_id:
        stmt = stmt.where(SupportTicket.client_id == client_id)

    alerts = []
    for t in db.scalars(stmt).all():
        days_open = (now - t.opened_at).days if t.opened_at else 0
        alerts.append(AlertItem(
            type="ticket_overdue",
            severity="warning",
            entity_type="support_ticket",
            entity_id=t.id,
            message=f"Ticket #{t.id} '{t.title}' lleva {days_open} día(s) abierto sin cierre",
            created_at=now,
        ))
    return alerts
