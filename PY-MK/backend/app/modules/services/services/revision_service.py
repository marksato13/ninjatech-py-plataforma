"""Pasos del borrador de un servicio. Los estados están en `revisiones.py`."""

from __future__ import annotations

import json

from fastapi import HTTPException
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.common.filtro_lineas import limite
from app.db.models.service import Service
from app.db.models.service_revision import ServiceRevision
from app.db.models.user import User
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.services import offers, revisiones
from app.modules.services.schemas.offer import OfferDetails, OfferRecord
from app.modules.services.schemas.revision import (
    ServiceContent,
    ServiceDraftAction,
    ServiceDraftReturn,
    ServiceDraftWrite,
    ServiceRevisionRead,
    ServiceRevisions,
)


def _respuesta(db: Session, service: Service, user: CurrentUser) -> ServiceRevisions:
    filas = list(db.scalars(select(ServiceRevision).where(
        ServiceRevision.service_id == service.id).order_by(ServiceRevision.revision.desc())))
    ids = {x for f in filas for x in (f.edited_by, f.approved_by) if x is not None}
    nombres = dict(db.execute(select(User.id, User.full_name).where(User.id.in_(ids))).all()) if ids else {}

    def contenido_visible(fila: Service | ServiceRevision) -> dict:
        # Los clientes anteriores rechazan campos extra dentro de offer_details.
        details = offers.visible_details(fila, user)
        return {
            **revisiones.contenido(fila),
            "offer_details": details.model_dump(include=set(OfferDetails.model_fields)),
            "readiness": details.readiness, "training_goal": details.training_goal, "tools": details.tools,
        }

    def leer(fila: ServiceRevision) -> ServiceRevisionRead:
        vista = ServiceRevisionRead.model_validate({
            **contenido_visible(fila), "id": fila.id, "service_id": fila.service_id,
            "revision": fila.revision, "status": fila.status, "edit_version": fila.edit_version,
            "review_note": fila.review_note, "approved_at": fila.approved_at, "updated_at": fila.updated_at,
        })
        vista.edited_by_name = nombres.get(fila.edited_by)
        vista.approved_by_name = nombres.get(fila.approved_by)
        return vista

    return ServiceRevisions(
        live=ServiceContent.model_validate(contenido_visible(service)),
        draft=next((leer(f) for f in filas if f.status in revisiones.ABIERTAS), None),
        history=[leer(f) for f in filas if f.status not in revisiones.ABIERTAS],
    )


def _cerrar(db: Session, user: CurrentUser, service: Service, accion: str, revision: int) -> ServiceRevisions:
    db.flush()
    # record() confirma el cambio y su auditoría juntos.
    AuditService(db).record(user.organization_id, f"service.{accion}", "services", str(service.id), user.id,
                            metadata_json=json.dumps({"revision": revision}))
    return _respuesta(db, service, user)


def open_revisions(db: Session, user: CurrentUser):
    stmt = select(ServiceRevision).join(Service, Service.id == ServiceRevision.service_id).where(
        ServiceRevision.organization_id == user.organization_id, ServiceRevision.status.in_(revisiones.ABIERTAS))
    if (lim := limite(db)) is not None:
        stmt = stmt.where(or_(Service.line_id.is_(None), Service.line_id.in_(lim.lineas)))
    return list(db.scalars(stmt.order_by(ServiceRevision.service_id)))


def read_revisions(db: Session, user: CurrentUser, service_id: int):
    return _respuesta(db, revisiones.servicio(db, user, service_id), user)


def save_draft(db: Session, user: CurrentUser, service_id: int, payload: ServiceDraftWrite):
    offers.lock_catalog(db, user.organization_id)
    service = revisiones.servicio(db, user, service_id, bloquear=True)
    draft = revisiones.abierta(db, service)
    fields = {"training_goal", "tools", "readiness"}
    datos = payload.model_dump(exclude=fields | {"edit_version", "offer_details"})
    # Las aplicaciones anteriores solo enviaban la composición. Mantener sus campos ausentes.
    previous = (draft or service).offer_details or {}
    prep = {key: previous[key] for key in fields if key in previous}
    prep.update(payload.model_dump(include=fields, exclude_unset=True))
    if payload.offer_details is None:
        datos["offer_details"] = {**previous, **prep} or None
    else:
        details = OfferRecord.model_validate({**payload.offer_details.model_dump(), **prep})
        datos["offer_details"] = offers.draft_details(db, user, service, draft, details, active=payload.active)
        if (draft or service).offer_details is None and datos["offer_details"] == {
            "kind": offers.kind_of(draft or service), "valid_from": None, "valid_until": None,
            "components": [], "private_repositories": None, "readiness": None, "training_goal": None, "tools": [],
        }:
            datos["offer_details"] = None
    offers.check_readiness(datos["offer_details"], payload.active, payload.is_public)
    fila = revisiones.guardar(db, user, service, payload.edit_version, datos)
    return _cerrar(db, user, service, "draft_saved", fila.revision)


def submit_draft(db: Session, user: CurrentUser, service_id: int, payload: ServiceDraftAction):
    service = revisiones.servicio(db, user, service_id, bloquear=True)
    fila = revisiones.exigir_abierta(db, service, payload.edit_version)
    if fila.status != "draft":
        raise HTTPException(409, "Ese borrador ya está enviado a aprobar")
    if revisiones.contenido(fila) == revisiones.contenido(service):
        raise HTTPException(409, "El borrador es igual a lo publicado: no hay nada que aprobar")
    fila.status = "submitted"
    fila.review_note = None
    fila.edit_version += 1
    return _cerrar(db, user, service, "draft_submitted", fila.revision)


def publish_draft(db: Session, user: CurrentUser, service_id: int, payload: ServiceDraftAction):
    offers.lock_catalog(db, user.organization_id)
    service = revisiones.servicio(db, user, service_id, bloquear=True)
    fila = revisiones.exigir_abierta(db, service, payload.edit_version)
    if fila.status != "submitted":
        raise HTTPException(409, "Solo se publica un borrador enviado a aprobar")
    offers.check_readiness(fila.offer_details, fila.active, fila.is_public)
    if service.active and not fila.active and offers.dependents(db, service):
        raise HTTPException(409, "Desvincula el servicio de sus paquetes antes de desactivarlo")
    if fila.offer_details or offers.kind_of(fila) == "package":
        details = OfferRecord.model_validate(fila.offer_details or {"kind": offers.kind_of(fila)})
        offers.validate_components(db, user, service, details, active=fila.active, publishing=True)
    revisiones.publicar(db, user, service, fila)
    return _cerrar(db, user, service, "published", fila.revision)


def return_draft(db: Session, user: CurrentUser, service_id: int, payload: ServiceDraftReturn):
    service = revisiones.servicio(db, user, service_id, bloquear=True)
    fila = revisiones.exigir_abierta(db, service, payload.edit_version)
    if fila.status != "submitted":
        raise HTTPException(409, "Solo se devuelve un borrador enviado a aprobar")
    fila.status = "draft"
    fila.review_note = payload.note
    fila.edit_version += 1
    return _cerrar(db, user, service, "draft_returned", fila.revision)


def discard_draft(db: Session, user: CurrentUser, service_id: int, edit_version: int):
    service = revisiones.servicio(db, user, service_id, bloquear=True)
    fila = revisiones.exigir_abierta(db, service, edit_version)
    numero = fila.revision
    db.delete(fila)
    return _cerrar(db, user, service, "draft_discarded", numero)


def restore_revision(db: Session, user: CurrentUser, service_id: int, revision_id: int):
    offers.lock_catalog(db, user.organization_id)
    service = revisiones.servicio(db, user, service_id, bloquear=True)
    anterior = db.scalar(select(ServiceRevision).where(
        ServiceRevision.id == revision_id, ServiceRevision.service_id == service.id,
        ServiceRevision.status == "superseded"))
    if anterior is None:
        raise HTTPException(404, "Versión no encontrada")
    if revisiones.abierta(db, service) is not None:
        raise HTTPException(409, "Ya hay un borrador abierto. Publícalo o descártalo antes de recuperar otra versión.")
    datos = revisiones.contenido(anterior)
    visible = OfferRecord.model_validate(datos["offer_details"] or {"kind": offers.kind_of(anterior)})
    if user.role != "super_admin":
        repositories = (service.offer_details or {}).get("private_repositories")
        visible = visible.model_copy(update={"private_repositories": repositories})
    datos["offer_details"] = offers.validate_components(db, user, service, visible, active=anterior.active)
    fila = revisiones.nueva(db, service, user.id, "draft", datos)
    return _cerrar(db, user, service, "revision_restored", fila.revision)
