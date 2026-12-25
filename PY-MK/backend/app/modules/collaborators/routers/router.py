"""Fichas de los colaboradores y su foto."""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.collaborators.schemas import CollaboratorCreate, CollaboratorRead, CollaboratorUpdate
from app.modules.collaborators.services import collaborator_service as service

router = APIRouter(prefix="/collaborators", tags=["collaborators"])


@router.get("/", response_model=list[CollaboratorRead])
def list_collaborators(
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> list[CollaboratorRead]:
    return service.list_collaborators(db, current_user)


@router.post("/", response_model=CollaboratorRead, status_code=status.HTTP_201_CREATED)
def create_collaborator(
    payload: CollaboratorCreate,
    response: Response,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> CollaboratorRead:
    ficha, nueva = service.create_collaborator(db, current_user, payload)
    if not nueva:
        response.status_code = status.HTTP_200_OK
    return ficha


@router.patch("/{profile_id}", response_model=CollaboratorRead)
def update_collaborator(
    profile_id: int,
    payload: CollaboratorUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> CollaboratorRead:
    return service.update_collaborator(db, current_user, profile_id, payload)


@router.post("/{profile_id}/photo", response_model=CollaboratorRead)
async def upload_collaborator_photo(
    profile_id: int,
    file: UploadFile = File(...),
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> CollaboratorRead:
    return await service.upload_collaborator_photo(db, current_user, profile_id, file)


@router.get("/{profile_id}/photo")
def download_collaborator_photo(
    profile_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
):
    return service.download_collaborator_photo(db, current_user, profile_id)


@router.delete("/{profile_id}")
def delete_collaborator(
    profile_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    return service.delete_collaborator(db, current_user, profile_id)
