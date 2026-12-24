import json

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.common.filtro_lineas import gestiona
from app.db.models.client_profile import ClientProfile
from app.db.models.enums import ProjectTaskStatus, RoleCode, UserStatus
from app.db.models.growth import TaskReview
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.project_repository import ProjectRepository
from app.db.models.project_task import ProjectTask
from app.db.models.project_tracking import ProjectUpdate
from app.db.models.repository_access_request import RepositoryAccessRequest
from app.db.models.user import User
from app.db.repositories.base import Repository
from app.modules.audit.services.audit_service import AuditService
from app.modules.projects import github_sync, task_evidence
from app.modules.projects.schemas import (
    ProjectTaskCreate,
    ProjectTaskRead,
    ProjectTaskUpdate,
)

router = APIRouter(prefix="/project-tasks", tags=["project-tasks"])
router.include_router(task_evidence.router)


class GitHubAssignment(BaseModel):
    repository_id: int
    project_id: int
    project_name: str
    number: int
    title: str
    status: str
    url: str
    milestone: str | None
    branch: str | None
    # Cuantas subtareas tiene y cuantas estan hechas; 0 de 0 significa que no
    # es una tarea con subtareas, no que las tenga todas sin hacer.
    subtasks_done: int = 0
    subtasks_total: int = 0
    # De que tarea cuelga, si cuelga de alguna. Puede venir aunque el padre no
    # este asignado a quien consulta: entonces es contexto, no navegacion.
    parent_number: int | None = None
    parent_title: str | None = None


class GitHubAssignments(BaseModel):
    issues: list[GitHubAssignment]
    unavailable_repositories: int


@router.get("/github", response_model=GitHubAssignments)
def list_github_assignments(
    user: CurrentUser = Depends(require_roles("super_admin", "admin", "collaborator")),
    db: Session = Depends(get_db),
) -> GitHubAssignments:
    access = RepositoryAccessRequest
    repo = ProjectRepository
    # Una solicitud posterior sustituye a la anterior, incluso tras un renombre.
    latest = select(access.id).where(
        access.organization_id == user.organization_id, access.project_id == repo.project_id,
        access.repository_id == repo.id, access.requested_by == user.id,
    ).order_by(access.id.desc()).limit(1).correlate(repo).scalar_subquery()
    stmt = (
        select(access, repo, Project.name)
        .join(repo, access.repository_id == repo.id)
        .join(Project, repo.project_id == Project.id)
        .where(
            access.id == latest, access.requested_by == user.id, access.status == "concedido",
            access.organization_id == user.organization_id, access.project_id == Project.id,
            repo.organization_id == user.organization_id, Project.organization_id == user.organization_id,
        )
        .order_by(access.resolved_at.desc(), access.id.desc())
    )
    if user.role == RoleCode.COLLABORATOR.value:
        stmt = stmt.where(select(ProjectMember.id).where(
            ProjectMember.project_id == Project.id, ProjectMember.user_id == user.id,
        ).exists())

    issues: list[GitHubAssignment] = []
    unavailable = 0
    seen: set[tuple[int, str, str]] = set()
    # Cierra la transacción de lectura antes de consultar GitHub.
    rows = [(r.id, r.project_id, name, r.url, a.github_user) for a, r, name in db.execute(stmt)]
    db.rollback()
    for repo_id, project_id, name, url, github_user in rows:
        target = github_sync.repo_de(url)
        if target is None:
            continue
        owner, name_on_github = target
        key = (project_id, owner.lower(), name_on_github.lower())
        if key in seen:
            continue
        seen.add(key)
        try:
            remote_issues = github_sync.leer_issues(owner, name_on_github, github_user=github_user)
        except (github_sync.SinConfigurar, github_sync.NoInstalada, httpx.HTTPError, KeyError, TypeError, ValueError):
            unavailable += 1
            continue
        issues.extend(
            GitHubAssignment(
                repository_id=repo_id, project_id=project_id, project_name=name, number=item.numero,
                title=item.titulo, status=item.status,
                url=f"https://github.com/{owner}/{name_on_github}/issues/{item.numero}",
                milestone=item.hito, branch=item.rama,
                subtasks_done=item.subtareas_hechas, subtasks_total=item.subtareas_total,
                parent_number=item.padre_numero, parent_title=item.padre_titulo,
            )
            for item in remote_issues
        )
    return GitHubAssignments(issues=issues, unavailable_repositories=unavailable)


class TeamAssignment(GitHubAssignment):
    assignees: list[str]


class TeamAssignments(BaseModel):
    issues: list[TeamAssignment]
    unavailable_repositories: int


@router.get("/github/team", response_model=TeamAssignments)
def github_team(
    project_id: int,
    user: CurrentUser = Depends(require_roles("super_admin", "admin")),
    db: Session = Depends(get_db),
) -> TeamAssignments:
    """Solo gestión de la línea, proyecto visible y concesión propia vigente por repositorio."""
    project = db.scalar(select(Project).where(
        Project.id == project_id, Project.organization_id == user.organization_id,
    ))
    if project is None or not gestiona(db, project):
        raise HTTPException(404, "Proyecto no disponible")
    access = RepositoryAccessRequest
    repo = ProjectRepository
    # No recuperar una concesión antigua si cambió el estado de la solicitud.
    latest = select(access.id).where(
        access.organization_id == user.organization_id, access.project_id == project_id,
        access.repository_id == repo.id, access.requested_by == user.id,
    ).order_by(access.id.desc()).limit(1).correlate(repo).scalar_subquery()
    rows = db.execute(select(repo.id, repo.url, access.github_user, access.status)
        .outerjoin(access, access.id == latest)
        .where(repo.project_id == project_id, repo.organization_id == user.organization_id)
        .order_by(repo.id)).all()
    name = project.name
    db.rollback()
    result = TeamAssignments(issues=[], unavailable_repositories=0)
    seen: set[tuple[str, str]] = set()
    for repo_id, url, username, state in rows:
        target = github_sync.repo_de(url)
        if not target or state != "concedido" or not username:
            result.unavailable_repositories += 1
            continue
        try:
            owner, remote = target
            key = (owner.lower(), remote.lower())
            if key in seen:
                continue
            items = github_sync.leer_issues(owner, remote, github_user=username, team=True)
            seen.add(key)
            batch = [
                TeamAssignment(
                    repository_id=repo_id, project_id=project_id, project_name=name,
                    number=i.numero, title=i.titulo, status=i.status, assignees=list(i.responsables),
                    url=f"https://github.com/{owner}/{remote}/issues/{i.numero}",
                    milestone=i.hito, branch=i.rama, subtasks_done=i.subtareas_hechas,
                    subtasks_total=i.subtareas_total, parent_number=i.padre_numero, parent_title=i.padre_titulo,
                ) for i in items
            ]
        except (github_sync.SinConfigurar, github_sync.NoInstalada, httpx.HTTPError, KeyError, TypeError, ValueError):
            result.unavailable_repositories += 1
            continue
        result.issues.extend(batch)
    return result


def registrar_tarea_hecha(db: Session, task: ProjectTask, nuevo: ProjectTaskStatus, actor: CurrentUser) -> None:
    """Cuando una tarea PASA a hecha, queda en la bitacora que ve el cliente.

    Solo en la transicion: marcar dos veces como hecha no escribe dos entradas, y
    reabrirla no borra la entrada anterior (la bitacora cuenta lo que paso).
    """
    if nuevo != ProjectTaskStatus.DONE or task.status == ProjectTaskStatus.DONE:
        return
    quien = db.get(User, task.assigned_user_id)
    db.add(ProjectUpdate(
        organization_id=task.organization_id, project_id=task.project_id, author_user_id=actor.id,
        kind="task_done", phase=task.phase,
        title=f"{(quien.full_name if quien else 'El equipo')} completó: {task.title}"[:160],
        visible_to_client=True))


def _si_validada_no_cambia(db: Session, task: ProjectTask, estado: ProjectTaskStatus, responsable: int) -> None:
    """Una tarea validada ya dio puntos: no se reabre ni cambia de manos."""
    if estado == task.status and responsable == task.assigned_user_id:
        return
    if db.scalar(select(TaskReview.id).where(TaskReview.task_id == task.id)) is not None:
        raise HTTPException(status_code=409, detail="La tarea ya está validada. Deshaz la validación antes de cambiarla.")


def _to_read(task: ProjectTask, project: Project, assigned_user: User, evidence=None) -> ProjectTaskRead:
    return ProjectTaskRead(
        id=task.id,
        organization_id=task.organization_id,
        project_id=task.project_id,
        project_name=project.name,
        evidence=evidence,
        assigned_user_id=task.assigned_user_id,
        assigned_user_name=assigned_user.full_name,
        title=task.title,
        description=task.description,
        status=task.status.value if isinstance(task.status, ProjectTaskStatus) else task.status,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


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
    stmt = select(ProjectTask, Project, User).join(
        Project, ProjectTask.project_id == Project.id
    ).join(User, ProjectTask.assigned_user_id == User.id).where(
        ProjectTask.organization_id == current_user.organization_id,
        Project.organization_id == current_user.organization_id,
        User.organization_id == current_user.organization_id,
    )
    if ticket_id is not None and finding_id is not None:
        raise HTTPException(422, "Elige un ticket o un hallazgo.")
    filtering = ticket_id is not None or finding_id is not None
    if filtering and current_user.role == RoleCode.CLIENT:
        raise task_evidence.missing()
    if ticket_id is not None:
        stmt = stmt.where(ProjectTask.ticket_id == ticket_id)
    if finding_id is not None:
        stmt = stmt.where(ProjectTask.finding_id == finding_id)

    if current_user.role == RoleCode.CLIENT.value:
        profile = db.scalar(
            select(ClientProfile).where(ClientProfile.user_id == current_user.id)
        )
        if not profile:
            return []
        stmt = stmt.where(Project.client_id == profile.client_id)
    elif current_user.role == RoleCode.COLLABORATOR.value:
        stmt = stmt.where(ProjectTask.assigned_user_id == current_user.id)
    else:
        stmt = stmt.where(ProjectTask.organization_id == current_user.organization_id)

    if project_id:
        stmt = stmt.where(ProjectTask.project_id == project_id)

    rows = db.execute(stmt).all()
    projects = {t.project_id for t, _, _ in rows if t.ticket_id or t.finding_id}
    sources = task_evidence.catalog(db, current_user, projects)
    result = []
    for task, project, user in rows:
        ref = sources.get((task.project_id, task.ticket_id, task.finding_id))
        if not filtering or ref is not None:
            result.append(_to_read(task, project, user, ref))
    return result


@router.post("/", response_model=ProjectTaskRead, status_code=status.HTTP_201_CREATED)
def create_project_task(
    payload: ProjectTaskCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ProjectTaskRead:
    project = db.scalar(
        select(Project).where(
            Project.id == payload.project_id,
            Project.organization_id == current_user.organization_id,
        )
    )
    if not project:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")

    assignee = select(User).where(
        User.id == payload.assigned_user_id,
        User.organization_id == current_user.organization_id,
        User.status == UserStatus.ACTIVE, User.is_active.is_(True),
        User.role_code.in_([RoleCode.COLLABORATOR, RoleCode.ADMIN, RoleCode.SUPER_ADMIN]),
    )
    if payload.expected_member_id is not None:
        # Impedir que una baja concurrente deje la delegación sin relación vigente.
        assignee = (
            assignee.join(ProjectMember, ProjectMember.user_id == User.id)
            .where(
                ProjectMember.id == payload.expected_member_id,
                ProjectMember.project_id == project.id,
                User.role_code == RoleCode.COLLABORATOR,
                User.status == UserStatus.ACTIVE,
                User.is_active.is_(True),
            )
            .with_for_update()
        )
    assigned_user = db.scalar(assignee)
    if not assigned_user:
        raise HTTPException(status_code=404, detail="El responsable no está disponible para esta tarea.")

    try:
        status_value = ProjectTaskStatus(payload.status)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Estado no válido") from exc

    task = ProjectTask(
        organization_id=current_user.organization_id,
        project_id=project.id,
        assigned_user_id=assigned_user.id,
        title=payload.title,
        description=payload.description,
        status=status_value,
        phase=project.phase,
    )
    task_evidence.bind(db, current_user, task, payload, project)
    db.add(task)
    db.flush()
    # AuditService confirma la tarea y su registro en la misma transacción.
    AuditService(db).record(
        current_user.organization_id, "project_task.created", "project_task", str(task.id), current_user.id,
    )
    db.refresh(task)
    return _to_read(task, project, assigned_user, task_evidence.evidence_for(db, current_user, task))


class TaskStatusIn(BaseModel):
    status: str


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
    task = db.scalar(select(ProjectTask).where(ProjectTask.id == task_id).with_for_update())
    if not task or task.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Tarea no encontrada")
    if current_user.role == RoleCode.COLLABORATOR.value and task.assigned_user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Tarea no encontrada")
    try:
        nuevo = ProjectTaskStatus(payload.status)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Estado no válido") from exc
    _si_validada_no_cambia(db, task, nuevo, task.assigned_user_id)
    registrar_tarea_hecha(db, task, nuevo, current_user)
    task.status = nuevo
    db.add(task)
    AuditService(db).record(current_user.organization_id, "project_task.status", "project_task",
                            str(task.id), current_user.id, metadata_json=json.dumps({"status": nuevo.value}))
    db.refresh(task)
    return _to_read(task, db.get(Project, task.project_id), db.get(User, task.assigned_user_id),
                    task_evidence.evidence_for(db, current_user, task))


@router.put("/{task_id}", response_model=ProjectTaskRead)
def update_project_task(
    task_id: int,
    payload: ProjectTaskUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> ProjectTaskRead:
    task = db.scalar(select(ProjectTask).where(ProjectTask.id == task_id).with_for_update())
    if not task or task.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Tarea no encontrada")

    project = db.scalar(select(Project).where(Project.id == task.project_id,
                                               Project.organization_id == current_user.organization_id))
    if project is None:
        raise task_evidence.missing()
    task_evidence.bind(db, current_user, task, payload, project)
    if payload.title is not None:
        if not payload.title.strip() or len(payload.title) > 160:
            raise HTTPException(422, "El título debe tener entre 1 y 160 caracteres.")
        task.title = payload.title.strip()
    if payload.description is not None:
        task.description = payload.description
    if payload.assigned_user_id is not None and (
        task.assigned_user_id != payload.assigned_user_id or payload.expected_member_id is not None
    ):
        member = select(ProjectMember.id).where(ProjectMember.project_id == project.id,
                                                  ProjectMember.user_id == payload.assigned_user_id)
        if payload.expected_member_id is not None:
            member = member.where(ProjectMember.id == payload.expected_member_id)
        assignee = db.scalar(select(User).where(
            User.id == payload.assigned_user_id, User.organization_id == current_user.organization_id,
            User.status == UserStatus.ACTIVE, User.is_active.is_(True),
            User.role_code.in_([RoleCode.COLLABORATOR, RoleCode.ADMIN, RoleCode.SUPER_ADMIN]),
        ))
        # El gestor que ya ve el proyecto puede asumir el trabajo. Una delegación
        # con ficha de equipo siempre debe conservar esa misma membresía.
        requires_member = payload.expected_member_id is not None or (
            payload.assigned_user_id != current_user.id and (
                project.admin_summary is not None
                or db.scalar(select(ProjectMember.id).where(ProjectMember.project_id == project.id)) is not None
            )
        )
        if not assignee or (requires_member and not db.scalar(member.with_for_update())):
            raise HTTPException(404, "Responsable no disponible en este equipo.")
        _si_validada_no_cambia(db, task, task.status, assignee.id)
        task.assigned_user_id = assignee.id
    if payload.status is not None:
        try:
            nuevo = ProjectTaskStatus(payload.status)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Estado no válido") from exc
        _si_validada_no_cambia(db, task, nuevo, task.assigned_user_id)
        registrar_tarea_hecha(db, task, nuevo, current_user)
        task.status = nuevo

    AuditService(db).record(
        current_user.organization_id, "project_task.updated", "project_task", str(task.id), current_user.id,
        metadata_json=json.dumps({"project_id": project.id, "assignee": task.assigned_user_id,
                                  "ticket_id": task.ticket_id, "finding_id": task.finding_id}),
    )
    db.refresh(task)

    project = db.get(Project, task.project_id)
    assigned_user = db.get(User, task.assigned_user_id)
    return _to_read(task, project, assigned_user, task_evidence.evidence_for(db, current_user, task))


@router.delete("/{task_id}")
def delete_project_task(
    task_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    task = Repository(db).get_by_id(ProjectTask, task_id)
    if not task or task.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Tarea no encontrada")
    db.delete(task)
    db.commit()
    return {"message": "Task deleted"}
