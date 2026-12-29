"""Borrador, aprobación e historial de un servicio (20-P-12).

    draft ──enviar──▶ submitted ──publicar──▶ published ──otra publicación──▶ superseded
      ▲                   │
      └── editar/devolver ┘

La web, el portal y la portada leen `services`. Esa fila solo cambia en `publicar`,
así que un borrador no puede verse fuera del panel aunque una consulta olvide filtrarlo.
"""

from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser
from app.common.filtro_lineas import limite
from app.core.time_utils import utcnow
from app.db.models.service import Service
from app.db.models.service_revision import ServiceRevision

CAMPOS = ("title", "category", "summary", "description", "price_label", "is_public", "active", "offer_details")
ABIERTAS = ("draft", "submitted")


def contenido(fila: Service | ServiceRevision) -> dict:
    return {campo: getattr(fila, campo) for campo in CAMPOS}


def servicio(db: Session, user: CurrentUser, service_id: int, *, bloquear: bool = False) -> Service:
    """El de su organización y sus líneas; cualquier otro es 404. Bloquearlo pone en fila los cambios."""
    stmt = select(Service).where(Service.id == service_id, Service.organization_id == user.organization_id)
    fila = db.scalar(stmt.with_for_update() if bloquear else stmt)
    lim = limite(db)
    if fila is None or (lim and fila.line_id is not None and fila.line_id not in lim.lineas):
        raise HTTPException(404, "Servicio no encontrado")
    return fila


def abierta(db: Session, service: Service) -> ServiceRevision | None:
    return db.scalar(select(ServiceRevision).where(
        ServiceRevision.service_id == service.id, ServiceRevision.status.in_(ABIERTAS)))


def exigir_abierta(db: Session, service: Service, edit_version: int) -> ServiceRevision:
    fila = abierta(db, service)
    if fila is None or fila.edit_version != edit_version:
        raise HTTPException(409, "El borrador cambió mientras lo revisabas. Actualiza para ver la última versión.")
    return fila


def nueva(db: Session, service: Service, user_id: int | None, status: str, datos: dict,
          revision: int | None = None) -> ServiceRevision:
    if revision is None:
        ultima = db.scalar(select(func.max(ServiceRevision.revision)).where(ServiceRevision.service_id == service.id))
        revision = (ultima or 0) + 1
    fila = ServiceRevision(organization_id=service.organization_id, service_id=service.id,
                           revision=revision, status=status, edit_version=1, edited_by=user_id, **datos)
    db.add(fila)
    db.flush()
    return fila


def guardar(db: Session, user: CurrentUser, service: Service, edit_version: int, datos: dict) -> ServiceRevision:
    fila = abierta(db, service)
    if (fila.edit_version if fila else 0) != edit_version:
        raise HTTPException(409, "Otra persona cambió este borrador. Actualiza antes de volver a guardar.")
    if fila is None:
        return nueva(db, service, user.id, "draft", datos)
    for campo, valor in datos.items():
        setattr(fila, campo, valor)
    # Lo enviado a aprobar y luego editado ya no es lo que se envió: vuelve a borrador.
    fila.status = "draft"
    fila.edited_by = user.id
    fila.edit_version += 1
    return fila


def publicar(db: Session, user: CurrentUser, service: Service, fila: ServiceRevision) -> None:
    vigente = db.scalar(select(ServiceRevision).where(
        ServiceRevision.service_id == service.id, ServiceRevision.status == "published"))
    en_la_web = contenido(service)
    if vigente is not None:
        vigente.status = "superseded"
    if vigente is None or contenido(vigente) != en_la_web:
        # Lo que se ve hoy no salió de una versión (alta directa o carga inicial): se guarda para poder volver.
        # Toma el número del borrador, que siempre es el último, y este pasa al siguiente.
        numero = fila.revision
        fila.revision = numero + 1
        db.flush()
        nueva(db, service, None, "superseded", en_la_web, numero)
    # Primero sale la anterior: el índice único admite una sola publicada.
    db.flush()
    for campo, valor in contenido(fila).items():
        setattr(service, campo, valor)
    fila.status = "published"
    fila.review_note = None
    fila.approved_by = user.id
    fila.approved_at = utcnow()
    fila.edit_version += 1