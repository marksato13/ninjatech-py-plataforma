"""Reglas del catálogo aplicadas al guardar y aprobar una revisión."""

from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.common.filtro_lineas import limite
from app.db.models.enums import RoleCode
from app.db.models.organization import Organization
from app.db.models.service import Service, offer_kind
from app.db.models.service_revision import ServiceRevision
from app.modules.auth.schemas import CurrentUser
from app.modules.services.schemas.offer import OfferRecord

def check_readiness(data: dict | None, active: bool, public: bool) -> None:
    state = (data or {}).get("readiness")
    if state == "training" and not (data.get("training_goal") or "").strip():
        raise HTTPException(422, "Indica una meta para el servicio en formación")
    if state and ((state == "available") != active or (state != "available" and public)):
        raise HTTPException(422, "Solo se puede activar o publicar un servicio disponible")


def kind_of(row: Service | ServiceRevision) -> str:
    return offer_kind(row.offer_details, row.category)


def in_window(row: Service) -> bool:
    data = row.offer_details or {}
    today = datetime.now(timezone(timedelta(hours=-5))).date().isoformat()
    start, end = data.get("valid_from"), data.get("valid_until")
    return (not start or start <= today) and (not end or today <= end)


def lock_catalog(db: Session, org_id: int) -> None:
    # Altas, bajas y cambios de composición no pueden intercalarse en la misma organización.
    db.execute(select(Organization.id).where(Organization.id == org_id).with_for_update())


def visible_details(row: Service | ServiceRevision, user: CurrentUser) -> OfferRecord:
    data = row.offer_details or {"kind": kind_of(row)}
    if user.role != RoleCode.SUPER_ADMIN.value:
        data = {key: value for key, value in data.items() if key != "private_repositories"}
    return OfferRecord.model_validate(data)


def dependents(db: Session, target: Service) -> bool:
    live = select(Service.offer_details).where(
        Service.organization_id == target.organization_id, Service.id != target.id,
        Service.offer_details.is_not(None),
    )
    pending = select(ServiceRevision.offer_details).where(
        ServiceRevision.organization_id == target.organization_id, ServiceRevision.service_id != target.id,
        ServiceRevision.status.in_(("draft", "submitted")), ServiceRevision.offer_details.is_not(None),
    )
    return any(
        item["service_id"] == target.id
        for data in db.scalars(live.union_all(pending))
        for item in (data or {}).get("components", [])
    )


def validate_components(
    db: Session, user: CurrentUser, service: Service, details: OfferRecord, *, active: bool, publishing: bool = False
) -> dict:
    ids = {item.service_id for item in details.components}
    if service.id in ids:
        raise HTTPException(422, "Un paquete no se puede incluir a sí mismo")
    if details.kind == "package" and publishing and active and not ids:
        raise HTTPException(422, "Un paquete activo debe tener al menos un servicio vinculado")
    if details.kind != "service" and publishing and dependents(db, service):
        raise HTTPException(409, "Desvincula este servicio de sus paquetes antes de cambiar su tipo")
    matches = {}
    if ids:
        stmt = select(Service).where(Service.organization_id == user.organization_id, Service.id.in_(ids))
        if (scope := limite(db)) is not None:
            stmt = stmt.where(or_(Service.line_id.is_(None), Service.line_id.in_(scope.lineas)))
        matches = {row.id: row for row in db.scalars(stmt)}
        if len(matches) != len(ids) or any(row.line_id != service.line_id for row in matches.values()):
            raise HTTPException(404, "Uno o más servicios vinculados no están disponibles en la misma línea")
        if any(kind_of(row) != "service" or (active and not row.active) for row in matches.values()):
            raise HTTPException(422, "Solo se pueden vincular servicios individuales activos")
    result = details.model_dump(mode="json")
    for item in result["components"]:
        item["service_title"] = matches[item["service_id"]].title
    return result


def draft_details(
    db: Session, user: CurrentUser, service: Service, draft: ServiceRevision | None,
    details: OfferRecord, *, active: bool,
) -> dict:
    previous = (draft.offer_details if draft else service.offer_details) or {}
    requested = details.private_repositories
    if requested is not None and user.role != RoleCode.SUPER_ADMIN.value:
        raise HTTPException(403, "Solo superadmin administra referencias privadas")
    result = validate_components(db, user, service, details, active=active)
    if requested is None:
        result["private_repositories"] = previous.get("private_repositories")
    return result
