"""Proyectos: listado, alta, ficha, edición y cliente asignado."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.projects.schemas import (
    ProjectClientAssign,
    ProjectCreate,
    ProjectRead,
    ProjectUpdate,
)
from app.modules.projects.schemas.project import ProjectSummary
from app.modules.projects.services import project_service as service

router = APIRouter(prefix="/projects", tags=["projects"])


@router.get("/summaries/available", response_model=list[ProjectSummary])
def available_summaries(
    current_user: CurrentUser = Depends(require_roles(RoleCode.ADMIN.value, RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
):
    """Solo nombre y texto aprobado, sin identificadores para abrir el detalle."""
    return service.available_summaries(db, current_user)


@router.get("/", response_model=list[ProjectRead])
def list_projects(
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[ProjectRead]:
    return service.list_projects(db, current_user)


@router.post("/", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
def create_project(
    payload: ProjectCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ProjectRead:
    return service.create_project(db, current_user, payload)


@router.put("/{project_id}/client", response_model=ProjectRead)
def assign_project_client(
    project_id: int,
    payload: ProjectClientAssign,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ProjectRead:
    """Asigna el cliente de un proyecto que no tiene. No permite cambiarlo.

    Cambiarlo entregaría al nuevo cliente los documentos y pagos del anterior.
    """
    return service.assign_project_client(db, current_user, project_id, payload)


@router.get("/{project_id}", response_model=ProjectRead)
def get_project(
    project_id: int,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> ProjectRead:
    return service.get_project(db, current_user, project_id)


@router.delete("/{project_id}")
def delete_project(
    project_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    return service.delete_project(db, current_user, project_id)


@router.put("/{project_id}", response_model=ProjectRead)
def update_project(
    project_id: int,
    payload: ProjectUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ProjectRead:
    return service.update_project(db, current_user, project_id, payload)
