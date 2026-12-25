"""Tareas de un proyecto: las de la plataforma y las leídas de GitHub."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.projects import task_evidence
from app.modules.projects.schemas import (
    ProjectTaskCreate,
    ProjectTaskRead,
    ProjectTaskUpdate,
)
from app.modules.projects.schemas.github import GitHubAssignments, TeamAssignments
from app.modules.projects.schemas.task import TaskStatusIn
from app.modules.projects.services import project_task_service as service

router = APIRouter(prefix="/project-tasks", tags=["project-tasks"])
router.include_router(task_evidence.router)


@router.get("/github", response_model=GitHubAssignments)
def list_github_assignments(
    user: CurrentUser = Depends(require_roles("super_admin", "admin", "collaborator")),
    db: Session = Depends(get_db),
) -> GitHubAssignments:
    return service.list_github_assignments(db, user)


@router.get("/github/team", response_model=TeamAssignments)
def github_team(
    project_id: int,
    user: CurrentUser = Depends(require_roles("super_admin", "admin")),
    db: Session = Depends(get_db),
) -> TeamAssignments:
    """Solo gestión de la línea, proyecto visible y concesión propia vigente por repositorio."""
    return service.github_team(db, user, project_id)


@router.get("/", response_model=list[ProjectTaskRead])
def list_project_tasks(
    ticket_id: int | None = None,
    finding_id: int | None = None,
    project_id: int | None = None,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[ProjectTaskRead]:
    return service.list_project_tasks(db, current_user, ticket_id, finding_id, project_id)


@router.post("/", response_model=ProjectTaskRead, status_code=status.HTTP_201_CREATED)
def create_project_task(
    payload: ProjectTaskCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ProjectTaskRead:
    return service.create_project_task(db, current_user, payload)


@router.patch("/{task_id}/status", response_model=ProjectTaskRead)
def update_my_task_status(
    task_id: int,
    payload: TaskStatusIn,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value
        )
    ),
    db: Session = Depends(get_db),
) -> ProjectTaskRead:
    """Cambia SOLO el estado de una tarea.

    Existe porque `PUT /project-tasks/{id}` es solo de admin, y eso dejaba al
    colaborador sin forma de decir "termine": veia su tarea y no podia moverla.

    Un colaborador solo puede mover las tareas ASIGNADAS A EL. La de otro
    devuelve 404, no 403: no se confirma que exista. Un admin mueve cualquiera
    de su organizacion. Titulo, descripcion y responsable siguen siendo del admin.
    """
    return service.update_my_task_status(db, current_user, task_id, payload)


@router.put("/{task_id}", response_model=ProjectTaskRead)
def update_project_task(
    task_id: int,
    payload: ProjectTaskUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ProjectTaskRead:
    return service.update_project_task(db, current_user, task_id, payload)


@router.delete("/{task_id}")
def delete_project_task(
    task_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    return service.delete_project_task(db, current_user, task_id)
