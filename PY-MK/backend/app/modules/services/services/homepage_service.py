"""Reglas de la portada: selección, orden y archivos."""

from __future__ import annotations

import logging

from fastapi import HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.storage import IMAGE_TYPES, storage
from app.core.config import settings
from app.db.models.organization import Organization
from app.db.models.service import Service
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.services.offers import in_window
from app.modules.services.schemas.homepage import ManagedHighlight, PublicHighlight, Selection

video_types = {"video/webm": ".webm", "video/mp4": ".mp4"}

slots = {"light-image", "dark-image", "light-video", "dark-video"}

logger = logging.getLogger(__name__)

headers = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}


def _eligible():
    return (
        Service.homepage_position.is_not(None),
        Service.active.is_(True),
        Service.is_public.is_(True),
    )


def _org_services(org_id: int):
    return select(Service).where(Service.organization_id == org_id)


def _lock_org(db: Session, org_id: int) -> None:
    if db.scalar(select(Organization.id).where(Organization.id == org_id).with_for_update()) is None:
        raise HTTPException(404, "Organización no encontrada")


def _service(db: Session, org_id: int, service_id: int) -> Service:
    row = db.scalar(_org_services(org_id).where(Service.id == service_id))
    if row is None:
        raise HTTPException(404, "Servicio no encontrado")
    return row


def _urls(service: Service, *, private: bool) -> dict[str, str]:
    prefix = "/api/v1/services/homepage"
    path = f"manage/{service.id}/media" if private else f"media/{service.id}"
    return {
        slot: f"{prefix}/{path}/{slot}"
        for slot, item in (service.homepage_media or {}).items()
        if slot in slots and storage.resolve(item["key"]).is_file()
    }


def _managed(service: Service) -> ManagedHighlight:
    return ManagedHighlight(
        id=service.id, title=service.title, slug=service.slug, summary=service.summary,
        active=service.active, is_public=service.is_public,
        position=service.homepage_position, media=_urls(service, private=True),
    )


def _management(db: Session, org_id: int) -> list[ManagedHighlight]:
    return [_managed(row) for row in db.scalars(_org_services(org_id).order_by(Service.title, Service.id))]


def _audit(db: Session, user: CurrentUser, action: str, target: int | None = None) -> None:
    AuditService(db).record(
        user.organization_id, action, "services", str(target) if target is not None else None, user.id,
    )


def _media_response(service: Service, slot: str) -> FileResponse:
    item = (service.homepage_media or {}).get(slot) if slot in slots else None
    if item:
        path = storage.resolve(item["key"])
        if path.is_file():
            return FileResponse(path, media_type=item["content_type"], headers=headers)
    raise HTTPException(404, "Medio no encontrado", headers=headers)


def _signature_matches(content_type: str, prefix: bytes) -> bool:
    signatures = {
        "image/jpeg": prefix.startswith(b"\xff\xd8\xff"),
        "image/png": prefix.startswith(b"\x89PNG\r\n\x1a\n"),
        "image/webp": prefix.startswith(b"RIFF") and prefix[8:12] == b"WEBP",
        "video/webm": prefix.startswith(b"\x1a\x45\xdf\xa3"),
        "video/mp4": prefix[4:8] == b"ftyp",
    }
    return signatures.get(content_type, False)


def _cleanup(previous: dict[str, str] | None) -> None:
    if previous is None:
        return
    try:
        storage.resolve(previous["key"]).unlink(missing_ok=True)
    except (OSError, HTTPException):
        logger.warning("No se pudo retirar un archivo de portada sin referencia")


def homepage(db: Session) -> list[PublicHighlight]:
    org_id = settings.homepage_organization_id
    if org_id is None:
        return []
    stmt = _org_services(org_id).where(*_eligible()).order_by(Service.homepage_position, Service.id)
    return [
        PublicHighlight(slug=row.slug, title=row.title, summary=row.summary, media=_urls(row, private=False))
        for row in db.scalars(stmt) if in_window(row)
    ]


def manage(db: Session, user: CurrentUser):
    return _management(db, user.organization_id)


def save_selection(db: Session, user: CurrentUser, payload: Selection):
    positions = {service_id: index for index, service_id in enumerate(payload.service_ids)}
    if len(positions) != len(payload.service_ids):
        raise HTTPException(422, "Un servicio solo puede seleccionarse una vez")
    _lock_org(db, user.organization_id)
    rows = {row.id: row for row in db.scalars(_org_services(user.organization_id))}
    current = sorted(
        (row for row in rows.values() if row.homepage_position is not None),
        key=lambda row: (row.homepage_position, row.id),
    )
    if payload.expected_service_ids != [row.id for row in current]:
        raise HTTPException(409, "La selección cambió. Revisa el orden actualizado antes de volver a guardar")
    if positions.keys() - rows.keys():
        raise HTTPException(404, "Servicio no encontrado")
    if any(
        rows[key].homepage_position is None and (not rows[key].active or not rows[key].is_public)
        for key in positions
    ):
        raise HTTPException(422, "Selecciona únicamente servicios activos y públicos")
    changed = False
    for key, row in rows.items():
        if row.homepage_position != positions.get(key):
            row.homepage_position = positions.get(key)
            changed = True
    if changed:
        _audit(db, user, "service.homepage.selection_updated")
    return _management(db, user.organization_id)


def public_media(db: Session, service_id: int, slot: str):
    org_id = settings.homepage_organization_id
    row = db.scalar(_org_services(org_id).where(Service.id == service_id, *_eligible())) if org_id else None
    if row is None or not in_window(row):
        raise HTTPException(404, "Medio no encontrado", headers=headers)
    return _media_response(row, slot)


def preview_media(db: Session, user: CurrentUser, service_id: int, slot: str):
    return _media_response(_service(db, user.organization_id, service_id), slot)


async def upload_media(
    db: Session,
    user: CurrentUser,
    service_id: int,
    slot: str,
    file: UploadFile,
):
    if slot not in slots:
        raise HTTPException(422, "Variante no válida")
    is_video = slot.endswith("-video")
    allowed = video_types if is_video else IMAGE_TYPES
    if file.content_type not in allowed or not _signature_matches(file.content_type, await file.read(16)):
        raise HTTPException(415, "Tipo de archivo no permitido")
    await file.seek(0)
    _service(db, user.organization_id, service_id)
    stored = await storage.save(
        file, f"homepage/{user.organization_id}", allowed, (12 if is_video else 4) * 1024 * 1024,
    )
    new_media = {"key": stored.key, "content_type": stored.content_type}
    try:
        # No esperar E/S asíncrona mientras se mantiene el bloqueo editorial.
        _lock_org(db, user.organization_id)
        row = _service(db, user.organization_id, service_id)
        media = dict(row.homepage_media or {})
        if is_video and slot.replace("-video", "-image") not in _urls(row, private=True):
            raise HTTPException(422, "Sube primero un póster para este tema")
    except Exception:
        _cleanup(new_media)
        raise
    previous = media.get(slot)
    media[slot] = new_media
    row.homepage_media = media
    _audit(db, user, "service.homepage.media_updated", row.id)
    _cleanup(previous)
    return _managed(row)


def remove_media(db: Session, user: CurrentUser, service_id: int, slot: str):
    if slot not in slots:
        raise HTTPException(422, "Variante no válida")
    _lock_org(db, user.organization_id)
    row = _service(db, user.organization_id, service_id)
    media = dict(row.homepage_media or {})
    if slot.endswith("-image") and slot.replace("-image", "-video") in media:
        raise HTTPException(422, "Retira primero la animación de este tema")
    previous = media.pop(slot, None)
    if previous:
        row.homepage_media = media
        _audit(db, user, "service.homepage.media_removed", row.id)
        _cleanup(previous)
    return _managed(row)
