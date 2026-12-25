"""Requisitos, recomendaciones y miembros de un proyecto."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.projects.schemas import (
    ProjectMemberCreate,
    ProjectMemberRead,
    ProjectRecommendationRead,
    ProjectRequirementCreate,
    ProjectRequirementRead,
)
from app.modules.projects.services import project_extras_service as service

router = APIRouter(prefix="", tags=["projects"])


@router.post("/project-requirements", response_model=ProjectRequirementRead)
def create_project_requirement(
    payload: ProjectRequirementCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ProjectRequirementRead:
    return service.create_project_requirement(db, current_user, payload)


@router.delete("/project-requirements/{requirement_id}", status_code=204)
def delete_project_requirement(
    requirement_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> None:
    return service.delete_project_requirement(db, current_user, requirement_id)


@router.get("/project-recommendations", response_model=list[ProjectRecommendationRead])
def list_project_recommendations(
    project_id: int = Query(...),
    refresh: bool = Query(default=False),
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> list[ProjectRecommendationRead]:
    return service.list_project_recommendations(db, current_user, project_id, refresh)


@router.get("/project-members", response_model=list[ProjectMemberRead])
def list_project_members(
    project_id: int | None = Query(default=None),
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> list[ProjectMemberRead]:
    return service.list_project_members(db, current_user, project_id)


@router.get("/project-requirements", response_model=list[ProjectRequirementRead])
def list_project_requirements(
    project_id: int = Query(...),
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> list[ProjectRequirementRead]:
    return service.list_project_requirements(db, current_user, project_id)


@router.post("/project-members", response_model=dict)
def create_project_member(
    payload: ProjectMemberCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    return service.create_project_member(db, current_user, payload)


@router.delete("/project-members/{member_id}", status_code=204)
def delete_project_member(
    member_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> None:
    return service.delete_project_member(db, current_user, member_id)
