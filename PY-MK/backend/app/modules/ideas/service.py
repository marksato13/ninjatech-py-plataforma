"""Reglas de Ideas: quién las ve, qué se puede cambiar y cómo se convierten en proyecto."""

from __future__ import annotations

import json

from fastapi import HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.common.filtro_lineas import limite
from app.common.modulos_persona import exigir_destino
from app.db.models.area import Area
from app.db.models.client import Client
from app.db.models.enums import ProjectStatus
from app.db.models.project import Project
from app.db.models.project_idea import ProjectIdea
from app.db.models.project_member import ProjectMember
from app.db.models.project_repository import ProjectRepository
from app.db.models.project_type import ProjectType
from app.db.models.service import Service
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.business_lines.asignadas import lineas_de
from app.modules.ideas.schemas import IdeaIn, IdeaUpdate, ConvertirIn, IdeaOut


def _idea(db: Session, user: CurrentUser, idea_id: int) -> ProjectIdea:
    """Bloqueada: dos conversiones a la vez no crean dos proyectos."""
    idea = db.scalar(select(ProjectIdea).where(
        ProjectIdea.id == idea_id, ProjectIdea.organization_id == user.organization_id
    ).with_for_update().execution_options(populate_existing=True))
    if idea is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Idea no encontrada")
    return idea


def _servicio(db: Session, user: CurrentUser, service_id: int) -> Service:
    s = db.scalar(select(Service).where(Service.id == service_id, Service.organization_id == user.organization_id))
    if s is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Servicio no encontrado")
    return s


def _area(db: Session, user: CurrentUser, area_id: int) -> int:
    a = db.scalar(select(Area).where(
        Area.id == area_id, or_(Area.organization_id == user.organization_id, Area.organization_id.is_(None))))
    if a is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Área no encontrada")
    if not a.is_active:
        raise HTTPException(status.HTTP_409_CONFLICT, "Esa área está desactivada")
    return a.id


def _comprobar(db: Session, user: CurrentUser, p: IdeaIn, actual: int | None = None) -> None:
    """La línea que ya tiene se conserva aunque después se apague."""
    if p.line_id is not None and p.line_id != actual and p.line_id not in {x.id for x in lineas_de(db, user)}:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Línea no encontrada")
    if "service_id" in p.model_fields_set and (p.service_id is not None or isinstance(p, IdeaUpdate)):
        exigir_destino(db, user, "services")
    if p.service_id is not None:
        _servicio(db, user, p.service_id)


def _valores(p: IdeaIn) -> dict:
    datos = p.model_dump(exclude_unset=isinstance(p, IdeaUpdate))
    return {k: (v or None) if k in ("problem", "stack", "prompt") else v for k, v in datos.items()}


# --------------------------------------------------------------------------
# Operaciones
# --------------------------------------------------------------------------


def listar(db: Session, user: CurrentUser) -> list[IdeaOut]:
    return db.scalars(select(ProjectIdea).where(ProjectIdea.organization_id == user.organization_id)
                      .order_by(ProjectIdea.id.desc()).limit(500)).all()


def crear(db: Session, user: CurrentUser, payload: IdeaIn) -> IdeaOut:
    _comprobar(db, user, payload)
    # Sin línea, la pone `filtro_lineas`.
    idea = ProjectIdea(organization_id=user.organization_id, **_valores(payload))
    db.add(idea)
    db.flush()
    AuditService(db).record(user.organization_id, "project_idea.created", "project_ideas", str(idea.id), user.id)
    return idea


def editar(db: Session, user: CurrentUser, idea_id: int, payload: IdeaUpdate) -> IdeaOut:
    idea = _idea(db, user, idea_id)
    if idea.project_id is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya es un proyecto: edítalo allí")
    _comprobar(db, user, payload, idea.line_id)
    if "line_id" in payload.model_fields_set and payload.line_id is None and limite(db) is not None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Elige una línea: sin ella dejarías de verla")
    for campo, valor in _valores(payload).items():
        setattr(idea, campo, valor)
    db.flush()
    AuditService(db).record(user.organization_id, "project_idea.updated", "project_ideas", str(idea.id), user.id)
    return idea


def borrar(db: Session, user: CurrentUser, idea_id: int) -> None:
    idea = _idea(db, user, idea_id)
    if idea.project_id is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya es un proyecto: no se borra")
    titulo = idea.title
    db.delete(idea)
    db.flush()
    AuditService(db).record(user.organization_id, "project_idea.deleted", "project_ideas", str(idea_id), user.id,
                            metadata_json=json.dumps({"title": titulo}))


def convertir(db: Session, user: CurrentUser, idea_id: int, payload: ConvertirIn) -> IdeaOut:
    exigir_destino(db, user, "projects", editar=True)
    exigir_destino(db, user, "services")
    if payload.client_id is not None:
        exigir_destino(db, user, "clients")
    idea = _idea(db, user, idea_id)
    if idea.project_id is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Esta idea ya es un proyecto")
    service_id = payload.service_id or idea.service_id
    if service_id is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Elige el servicio")
    servicio = _servicio(db, user, service_id)
    area_id = _area(db, user, payload.area_id) if payload.area_id is not None else servicio.area_id
    if area_id is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Ese servicio no tiene área: elige una")
    tipo = db.get(ProjectType, payload.project_type_id)
    if tipo is None or tipo.organization_id not in (None, user.organization_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Tipo de proyecto no encontrado")
    if payload.client_id is not None and db.scalar(select(Client.id).where(
            Client.id == payload.client_id, Client.organization_id == user.organization_id)) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cliente no encontrado")
    proyecto = Project(
        admin_summary=payload.admin_summary,
        organization_id=user.organization_id, client_id=payload.client_id, project_type_id=tipo.id,
        area_id=area_id, service_id=servicio.id, line_id=idea.line_id, name=payload.name or idea.title,
        description=idea.problem[:255] if idea.problem else None, status=ProjectStatus.PLANNING,
    )
    db.add(proyecto)
    db.flush()
    if payload.admin_summary is not None or payload.repository_url:
        db.add(ProjectMember(project_id=proyecto.id, user_id=user.id, role_in_project="Responsable"))
    if payload.repository_url:
        db.add(ProjectRepository(organization_id=user.organization_id, project_id=proyecto.id,
                                 name=payload.repository_url.rsplit("/", 1)[1][:80], url=payload.repository_url))
    idea.project_id = proyecto.id
    idea.service_id = servicio.id
    db.flush()
    AuditService(db).record(user.organization_id, "project_idea.converted", "project_ideas", str(idea.id), user.id,
                            metadata_json=json.dumps({"project_id": proyecto.id, "restricted": payload.admin_summary is not None,
                                                      "linked": bool(payload.repository_url)}))
    return idea
