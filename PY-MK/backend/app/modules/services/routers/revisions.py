import json

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.common.filtro_lineas import limite
from app.db.models.enums import RoleCode
from app.db.models.service import Service
from app.db.models.service_revision import ServiceRevision
from app.db.models.user import User
from app.modules.audit.services.audit_service import AuditService
from app.modules.services import revisiones
from app.modules.services.schemas.revision import (
    OpenRevision,
    ServiceContent,
    ServiceDraftAction,
    ServiceDraftReturn,
    ServiceDraftWrite,
    ServiceRevisionRead,
    ServiceRevisions,
)

router = APIRouter(prefix="/services", tags=["services"])
editor = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
aprobador = require_roles(RoleCode.SUPER_ADMIN.value)


def _respuesta(db: Session, service: Service) -> ServiceRevisions:
    filas = list(db.scalars(select(ServiceRevision).where(
        ServiceRevision.service_id == service.id).order_by(ServiceRevision.revision.desc())))
    ids = {x for f in filas for x in (f.edited_by, f.approved_by) if x is not None}
    nombres = dict(db.execute(select(User.id, User.full_name).where(User.id.in_(ids))).all()) if ids else {}

    def leer(fila: ServiceRevision) -> ServiceRevisionRead:
        vista = ServiceRevisionRead.model_validate(fila)
        vista.edited_by_name = nombres.get(fila.edited_by)
        vista.approved_by_name = nombres.get(fila.approved_by)
        return vista

    return ServiceRevisions(
        live=ServiceContent.model_validate(service),
        draft=next((leer(f) for f in filas if f.status in revisiones.ABIERTAS), None),
        history=[leer(f) for f in filas if f.status not in revisiones.ABIERTAS],
    )


def _cerrar(db: Session, user: CurrentUser, service: Service, accion: str, revision: int) -> ServiceRevisions:
    db.flush()
    # record() confirma el cambio y su auditoría juntos.
    AuditService(db).record(user.organization_id, f"service.{accion}", "services", str(service.id), user.id,
                            metadata_json=json.dumps({"revision": revision}))
    return _respuesta(db, service)


@router.get("/revisions/open", response_model=list[OpenRevision])
def open_revisions(user: CurrentUser = Depends(editor), db: Session = Depends(get_db)):
    """Servicios con cambios sin publicar, para señalarlos en el catálogo."""
    stmt = select(ServiceRevision).join(Service, Service.id == ServiceRevision.service_id).where(
        ServiceRevision.organization_id == user.organization_id, ServiceRevision.status.in_(revisiones.ABIERTAS))
    if (lim := limite(db)) is not None:
        stmt = stmt.where(or_(Service.line_id.is_(None), Service.line_id.in_(lim.lineas)))
    return list(db.scalars(stmt.order_by(ServiceRevision.service_id)))


@router.get("/{service_id}/revisions", response_model=ServiceRevisions)
def read_revisions(service_id: int, user: CurrentUser = Depends(editor), db: Session = Depends(get_db)):
    return _respuesta(db, revisiones.servicio(db, user, service_id))


@router.put("/{service_id}/draft", response_model=ServiceRevisions)
def save_draft(service_id: int, payload: ServiceDraftWrite, user: CurrentUser = Depends(editor),
               db: Session = Depends(get_db)):
    service = revisiones.servicio(db, user, service_id, bloquear=True)
    fila = revisiones.guardar(db, user, service, payload.edit_version, payload.model_dump(exclude={"edit_version"}))
    return _cerrar(db, user, service, "draft_saved", fila.revision)


@router.post("/{service_id}/draft/submit", response_model=ServiceRevisions)
def submit_draft(service_id: int, payload: ServiceDraftAction, user: CurrentUser = Depends(editor),
                 db: Session = Depends(get_db)):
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


@router.post("/{service_id}/draft/publish", response_model=ServiceRevisions)
def publish_draft(service_id: int, payload: ServiceDraftAction, user: CurrentUser = Depends(aprobador),
                  db: Session = Depends(get_db)):
    service = revisiones.servicio(db, user, service_id, bloquear=True)
    fila = revisiones.exigir_abierta(db, service, payload.edit_version)
    if fila.status != "submitted":
        raise HTTPException(409, "Solo se publica un borrador enviado a aprobar")
    revisiones.publicar(db, user, service, fila)
    return _cerrar(db, user, service, "published", fila.revision)


@router.post("/{service_id}/draft/return", response_model=ServiceRevisions)
def return_draft(service_id: int, payload: ServiceDraftReturn, user: CurrentUser = Depends(aprobador),
                 db: Session = Depends(get_db)):
    service = revisiones.servicio(db, user, service_id, bloquear=True)
    fila = revisiones.exigir_abierta(db, service, payload.edit_version)
    if fila.status != "submitted":
        raise HTTPException(409, "Solo se devuelve un borrador enviado a aprobar")
    fila.status = "draft"
    fila.review_note = payload.note
    fila.edit_version += 1
    return _cerrar(db, user, service, "draft_returned", fila.revision)


@router.delete("/{service_id}/draft", response_model=ServiceRevisions)
def discard_draft(service_id: int, edit_version: int = Query(ge=1), user: CurrentUser = Depends(editor),
                  db: Session = Depends(get_db)):
    service = revisiones.servicio(db, user, service_id, bloquear=True)
    fila = revisiones.exigir_abierta(db, service, edit_version)
    numero = fila.revision
    db.delete(fila)
    return _cerrar(db, user, service, "draft_discarded", numero)


@router.post("/{service_id}/revisions/{revision_id}/restore", response_model=ServiceRevisions)
def restore_revision(service_id: int, revision_id: int, user: CurrentUser = Depends(editor),
                     db: Session = Depends(get_db)):
    """Copia una versión anterior a un borrador nuevo. Vuelve a la web por la misma aprobación."""
    service = revisiones.servicio(db, user, service_id, bloquear=True)
    anterior = db.scalar(select(ServiceRevision).where(
        ServiceRevision.id == revision_id, ServiceRevision.service_id == service.id,
        ServiceRevision.status == "superseded"))
    if anterior is None:
        raise HTTPException(404, "Versión no encontrada")
    if revisiones.abierta(db, service) is not None:
        raise HTTPException(409, "Ya hay un borrador abierto. Publícalo o descártalo antes de recuperar otra versión.")
    fila = revisiones.nueva(db, service, user.id, "draft", revisiones.contenido(anterior))
    return _cerrar(db, user, service, "revision_restored", fila.revision)