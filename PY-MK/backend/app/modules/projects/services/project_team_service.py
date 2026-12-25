"""Reglas de los equipos guardados y de su alta en un proyecto, con vista previa firmada."""

from __future__ import annotations

import hashlib
import hmac
import json

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.filtro_lineas import gestiona, limite
from app.core.config import settings
from app.db.models.enums import UserStatus
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.project_team import ProjectTeam, ProjectTeamConfirmation
from app.db.models.user import User
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.projects.schemas.team import (
    TeamConfirm,
    TeamCreate,
    TeamMemberPreview,
    TeamPreview,
    TeamResult,
    TeamSelection,
    TeamSummary,
)
from app.modules.projects.services.members import lock_project, visible_internal_users


def _active(user: User) -> bool:
    return user.is_active and user.status == UserStatus.ACTIVE


def _catalog(db: Session, actor: CurrentUser):
    return select(ProjectTeam).where(ProjectTeam.organization_id == actor.organization_id)


def _team(db: Session, actor: CurrentUser, team_id: int, *, lock: bool = False) -> tuple[ProjectTeam, list[User]]:
    query = _catalog(db, actor).where(ProjectTeam.id == team_id)
    if lock:
        query = query.with_for_update(read=True)
    team = db.scalar(query)
    if team is None:
        raise HTTPException(404, "Equipo no encontrado")
    users = list(db.scalars(visible_internal_users(db, actor.organization_id, team.user_ids).order_by(User.id)))
    if limite(db) is not None and not users:
        raise HTTPException(404, "Equipo no encontrado")
    return team, users


def _project(db: Session, actor: CurrentUser, project_id: int, *, lock: bool = False) -> Project:
    project = (
        lock_project(db, project_id, actor.organization_id) if lock else
        db.scalar(select(Project).where(Project.id == project_id, Project.organization_id == actor.organization_id))
    )
    if project is None:
        raise HTTPException(404, "Proyecto no encontrado")
    if not gestiona(db, project):
        raise HTTPException(403, "El equipo lo gestiona quien lleva la línea del proyecto")
    return project


def _preview(db: Session, actor: CurrentUser, project: Project, team: ProjectTeam, users: list[User]) -> TeamPreview:
    assigned = db.execute(
        select(ProjectMember.id, ProjectMember.user_id)
        .where(ProjectMember.project_id == project.id)
        .order_by(ProjectMember.id)
    ).all()
    assigned_ids = {row.user_id for row in assigned}
    members = [
        TeamMemberPreview(
            user_id=user.id,
            name=user.full_name,
            status="present" if user.id in assigned_ids else "eligible" if _active(user) else "unavailable",
        )
        for user in users
    ]
    snapshot = json.dumps([
        actor.organization_id, actor.id, project.id, team.id, team.name, sorted(team.user_ids),
        [tuple(row) for row in assigned], [member.model_dump() for member in members],
    ], sort_keys=True).encode()
    token = hmac.new(settings.jwt_secret_key.encode(), b"project-team-preview:" + snapshot, "sha256").hexdigest()
    return TeamPreview(preview_token=token, members=members, historical_conflict=len(assigned) != len(assigned_ids))


def list_project_teams(db: Session, actor: CurrentUser) -> list[TeamSummary]:
    visible = None
    if limite(db) is not None:
        visible = set(db.scalars(visible_internal_users(db, actor.organization_id).with_only_columns(
            User.id
        )))
    return [
        TeamSummary(id=team.id, name=team.name)
        for team in db.scalars(_catalog(db, actor).order_by(ProjectTeam.name, ProjectTeam.id))
        if visible is None or visible.intersection(team.user_ids)
    ]


def create_project_team(db: Session, actor: CurrentUser, payload: TeamCreate) -> TeamSummary:
    ids = sorted(set(payload.user_ids))
    users = list(db.scalars(visible_internal_users(db, actor.organization_id, ids)))
    if len(users) != len(ids) or any(not _active(user) for user in users):
        raise HTTPException(404, "Una o más personas no están disponibles")
    team = ProjectTeam(organization_id=actor.organization_id, name=payload.name, user_ids=ids)
    db.add(team)
    db.flush()
    result = TeamSummary(id=team.id, name=team.name)
    AuditService(db).record(actor.organization_id, "project.team_created", "project_teams", str(team.id), actor.id)
    return result


def preview_project_team(
    db: Session,
    actor: CurrentUser,
    project_id: int,
    payload: TeamSelection,
) -> TeamPreview:
    project = _project(db, actor, project_id)
    team, users = _team(db, actor, payload.team_id)
    return _preview(db, actor, project, team, users)


def confirm_project_team(
    db: Session,
    actor: CurrentUser,
    project_id: int,
    payload: TeamConfirm,
) -> TeamResult:
    project = _project(db, actor, project_id, lock=True)
    team, users = _team(db, actor, payload.team_id, lock=True)
    selected = sorted(set(payload.user_ids))
    if not set(selected).issubset(user.id for user in users if _active(user)):
        raise HTTPException(404, "Una o más personas no están disponibles")
    fingerprint = hashlib.sha256(json.dumps([team.id, selected, payload.preview_token]).encode()).hexdigest()
    key = (actor.organization_id, project.id, actor.id, str(payload.request_id))
    receipt = db.get(ProjectTeamConfirmation, key)
    if receipt:
        if receipt.fingerprint != fingerprint:
            raise HTTPException(409, "La solicitud ya se usó con otra selección")
        return TeamResult(added_user_ids=receipt.added_user_ids)

    preview = _preview(db, actor, project, team, users)
    if preview.historical_conflict:
        raise HTTPException(409, "Hay membresías duplicadas que deben revisarse")
    eligible = {member.user_id for member in preview.members if member.status == "eligible"}
    if not hmac.compare_digest(payload.preview_token, preview.preview_token) or not set(selected).issubset(eligible):
        raise HTTPException(409, "El equipo o el proyecto cambió. Revisa la selección de nuevo")

    db.add_all(ProjectMember(project_id=project.id, user_id=user_id) for user_id in selected)
    db.add(ProjectTeamConfirmation(
        organization_id=key[0], project_id=key[1], actor_id=key[2], request_id=key[3],
        fingerprint=fingerprint, added_user_ids=selected,
    ))
    # La auditoría confirma la misma transacción que las altas y el recibo.
    AuditService(db).record(
        actor.organization_id, "project.team_added", "projects", str(project.id), actor.id,
        metadata_json=json.dumps({"team_id": team.id, "count": len(selected)}),
    )
    return TeamResult(added_user_ids=selected)
