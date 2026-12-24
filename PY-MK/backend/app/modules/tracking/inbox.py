"""Conversación compartida entre el cliente y el equipo del proyecto."""

from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, StringConstraints
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user
from app.common.deps.database import get_db
from app.db.models.project import Project
from app.db.models.project_message import ProjectMessage
from app.db.models.project_task import ProjectTask
from app.modules.audit.services.audit_service import AuditService
from app.common.acceso_proyecto import cargar_proyecto, proyecto_gestionable

router = APIRouter(prefix="/tracking/projects/{project_id}/inbox", tags=["tracking"])


class MessageIn(BaseModel):
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class MessageOut(BaseModel):
    id: int
    from_team: bool
    body: str
    created_at: datetime
    task_id: int | None


class TaskOut(BaseModel):
    task_id: int


def scoped_messages(project: Project):
    return select(ProjectMessage).where(
        ProjectMessage.project_id == project.id,
        ProjectMessage.organization_id == project.organization_id,
    )


def present(message: ProjectMessage, team: bool) -> MessageOut:
    return MessageOut(id=message.id, from_team=message.from_team, body=message.body,
                      created_at=message.created_at.replace(tzinfo=timezone.utc),
                      task_id=message.task_id if team else None)


@router.get("", response_model=list[MessageOut])
def list_messages(project_id: int, before: Annotated[int | None, Query(gt=0)] = None,
                  user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    project, team = cargar_proyecto(db, user, project_id)
    query = scoped_messages(project)
    if before is not None:
        query = query.where(ProjectMessage.id < before)
    rows = db.scalars(query.order_by(ProjectMessage.id.desc()).limit(50)).all()
    return [present(row, team) for row in reversed(rows)]


@router.post("", response_model=MessageOut, status_code=201)
def send_message(project_id: int, payload: MessageIn,
                 user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    project, team = cargar_proyecto(db, user, project_id)
    row = ProjectMessage(organization_id=project.organization_id, project_id=project.id,
                         author_id=user.id, from_team=team, body=payload.body)
    db.add(row)
    db.flush()
    AuditService(db).record(organization_id=project.organization_id, user_id=user.id,
                            action="create", entity_type="project_message", entity_id=str(row.id))
    return present(row, team)


@router.post("/{message_id}/task", response_model=TaskOut)
def create_task_from_message(project_id: int, message_id: int,
                             user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    project = proyecto_gestionable(db, user, project_id)
    source = db.scalar(scoped_messages(project).where(ProjectMessage.id == message_id).with_for_update())
    if source is None:
        raise HTTPException(404, "Mensaje no encontrado")
    if source.task_id is not None:
        return TaskOut(task_id=source.task_id)
    task = ProjectTask(organization_id=project.organization_id, project_id=project.id,
                       assigned_user_id=user.id, title=" ".join(source.body.split())[:160],
                       description=source.body[:500], phase=project.phase)
    db.add(task)
    db.flush()
    source.task_id = task.id
    AuditService(db).record(organization_id=project.organization_id, user_id=user.id,
                            action="create", entity_type="project_task", entity_id=str(task.id))
    return TaskOut(task_id=task.id)
