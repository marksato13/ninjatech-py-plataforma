"""Equipos guardados: listado, alta, vista previa y confirmación en un proyecto."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.projects.schemas.team import (
    TeamConfirm,
    TeamCreate,
    TeamPreview,
    TeamResult,
    TeamSelection,
    TeamSummary,
)
from app.modules.projects.services import project_team_service as service

router = APIRouter(tags=["projects"])

TeamAdmin = Annotated[CurrentUser, Depends(require_roles(RoleCode.ADMIN.value, RoleCode.SUPER_ADMIN.value))]
Database = Annotated[Session, Depends(get_db)]


@router.get("/project-teams", response_model=list[TeamSummary])
def list_project_teams(actor: TeamAdmin, db: Database) -> list[TeamSummary]:
    return service.list_project_teams(db, actor)


@router.post("/project-teams", response_model=TeamSummary)
def create_project_team(payload: TeamCreate, actor: TeamAdmin, db: Database) -> TeamSummary:
    return service.create_project_team(db, actor, payload)


@router.post("/projects/{project_id}/team-preview", response_model=TeamPreview)
def preview_project_team(project_id: int, payload: TeamSelection, actor: TeamAdmin, db: Database) -> TeamPreview:
    return service.preview_project_team(db, actor, project_id, payload)


@router.post("/projects/{project_id}/team-confirmation", response_model=TeamResult)
def confirm_project_team(project_id: int, payload: TeamConfirm, actor: TeamAdmin, db: Database) -> TeamResult:
    return service.confirm_project_team(db, actor, project_id, payload)
