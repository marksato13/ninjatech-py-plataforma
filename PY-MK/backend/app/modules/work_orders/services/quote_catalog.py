"""Frontera entre el catálogo interno y la propuesta comercial que recibe el cliente."""

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.modulos_persona import exigir_destino
from app.db.models.enums import ServiceRequestStatus
from app.db.models.service import Service
from app.db.models.service_request import ServiceRequest
from app.db.models.service_revision import ServiceRevision
from app.db.models.work_order import WorkRequest
from app.modules.auth.schemas import CurrentUser
from app.modules.services import offers, revisiones
from app.modules.work_orders.schemas.work_order import CatalogPart, CatalogSnapshot, QuoteItemIn


def available(db: Session, actor: CurrentUser, service_id: int) -> Service:
    exigir_destino(db, actor, "services")
    service = revisiones.servicio(db, actor, service_id)
    if not service.active or not offers.in_window(service):
        raise HTTPException(409, "La oferta está desactivada o fuera de vigencia.")
    return service


def link_request(db: Session, actor: CurrentUser, request: WorkRequest, source_id: int | None) -> None:
    if source_id is None:
        return
    source = db.scalar(select(ServiceRequest).where(
        ServiceRequest.id == source_id, ServiceRequest.service_id == request.service_id,
        ServiceRequest.client_id == request.client_id,
    ).with_for_update())
    if not source:
        raise HTTPException(404, "Solicitud de servicio no encontrada.")
    if source.status == ServiceRequestStatus.CLOSED or source.project_id is not None:
        raise HTTPException(409, "La solicitud de servicio ya se cerró o se convirtió en proyecto.")
    if db.scalar(select(WorkRequest.id).where(
        WorkRequest.organization_id == actor.organization_id, WorkRequest.service_request_id == source_id,
    )):
        raise HTTPException(409, "La solicitud de servicio ya está vinculada a un trabajo.")
    request.service_request_id = source_id


def capture(db: Session, actor: CurrentUser, request: WorkRequest) -> dict | None:
    """Usar bajo el bloqueo de la organización. Nunca copiar campos internos ni repositorios."""
    if request.service_id is None:
        return None
    service = available(db, actor, request.service_id)
    if service.line_id is not None and service.line_id != request.line_id:
        raise HTTPException(409, "La línea de la oferta cambió. Revisa la solicitud.")
    details = offers.visible_details(service, actor)
    ids = {part.service_id for part in details.components}
    children = {}
    if ids:
        children = {row.id: row for row in db.scalars(select(Service).where(
            Service.id.in_(ids), Service.organization_id == actor.organization_id, Service.active.is_(True),
            Service.line_id == service.line_id,
        )) if offers.in_window(row) and row.offer_type == "service"}
    if ids != children.keys() or (details.kind == "package" and not ids):
        raise HTTPException(409, "Revisa los componentes del paquete y sus vigencias antes de cotizar.")
    published = db.scalar(select(ServiceRevision).where(
        ServiceRevision.service_id == service.id, ServiceRevision.organization_id == actor.organization_id,
        ServiceRevision.status == "published",
    ))
    revision = published.revision if published and revisiones.contenido(published) == revisiones.contenido(service) else None
    return CatalogSnapshot(
        title=service.title, kind=details.kind, revision=revision,
        summary=service.summary if service.is_public else None,
        valid_from=details.valid_from, valid_until=details.valid_until,
        components=[CatalogPart(title=children[c.service_id].title, quantity=c.quantity, unit=c.unit,
                                duration_months=c.duration_months) for c in details.components],
    ).model_dump(mode="json")


def suggested_items(snapshot: dict) -> list[QuoteItemIn]:
    offer = CatalogSnapshot.model_validate(snapshot)
    if not offer.components:
        return [QuoteItemIn(kind="labor", description=offer.title, quantity=1, unit_price=0, billing="setup")]
    return [QuoteItemIn(kind="labor", quantity=part.quantity, unit_price=0, billing="setup",
                        description=f"{part.title} · {part.unit}" +
                        (f" · {part.duration_months} meses" if part.duration_months else ""))
            for part in offer.components]
