"""Servicios destacados en la portada y sus imágenes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Response, UploadFile
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.services.schemas.homepage import ManagedHighlight, PublicHighlight, Selection
from app.modules.services.services import homepage_service as service

router = APIRouter(prefix="/services/homepage", tags=["services"])

super_admin = require_roles(RoleCode.SUPER_ADMIN.value)


@router.get("", response_model=list[PublicHighlight])
def homepage(response: Response, db: Session = Depends(get_db)):
    response.headers.update(service.headers)
    return service.homepage(db)


@router.get("/manage", response_model=list[ManagedHighlight])
def manage(user: CurrentUser = Depends(super_admin), db: Session = Depends(get_db)):
    return service.manage(db, user)


@router.put("/manage", response_model=list[ManagedHighlight])
def save_selection(payload: Selection, user: CurrentUser = Depends(super_admin), db: Session = Depends(get_db)):
    return service.save_selection(db, user, payload)


@router.get("/media/{service_id}/{slot}")
def public_media(service_id: int, slot: str, db: Session = Depends(get_db)):
    return service.public_media(db, service_id, slot)


@router.get("/manage/{service_id}/media/{slot}")
def preview_media(service_id: int, slot: str, user: CurrentUser = Depends(super_admin), db: Session = Depends(get_db)):
    return service.preview_media(db, user, service_id, slot)


@router.post("/manage/{service_id}/media/{slot}", response_model=ManagedHighlight)
async def upload_media(
    service_id: int, slot: str, file: UploadFile,
    user: CurrentUser = Depends(super_admin), db: Session = Depends(get_db),
):
    return await service.upload_media(db, user, service_id, slot, file)


@router.delete("/manage/{service_id}/media/{slot}", response_model=ManagedHighlight)
def remove_media(service_id: int, slot: str, user: CurrentUser = Depends(super_admin), db: Session = Depends(get_db)):
    return service.remove_media(db, user, service_id, slot)
