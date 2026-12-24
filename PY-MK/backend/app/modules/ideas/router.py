"""Ideas de proyecto. Solo admins; cada uno ve las de sus líneas.

    GET    /project-ideas               lista
    POST   /project-ideas               crear
    PUT    /project-ideas/{id}          editar
    DELETE /project-ideas/{id}          borrar, si no se convirtió
    POST   /project-ideas/{id}/convert  crear el proyecto
"""

from __future__ import annotations

import json
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, StringConstraints, field_validator, model_validator
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.common.filtro_lineas import limite
from app.common.modulos_persona import exigir_destino
from app.db.models.area import Area
from app.db.models.client import Client
from app.db.models.enums import ProjectStatus, RoleCode
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.project_repository import ProjectRepository
from app.modules.projects.github_sync import repo_de
from app.db.models.project_idea import ProjectIdea
from app.db.models.project_type import ProjectType
from app.db.models.service import Service
from app.modules.audit.services.audit_service import AuditService
from app.modules.business_lines.asignadas import lineas_de

router = APIRouter(prefix="/project-ideas", tags=["project-ideas"])

_ADMIN = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)

Titulo = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=160)]


def _texto(maximo: int):
    return Annotated[str, StringConstraints(strip_whitespace=True, max_length=maximo)]


class IdeaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Titulo
    problem: _texto(1000) | None = None
    stack: _texto(500) | None = None
    prompt: _texto(4000) | None = None
    status: Literal["new", "evaluating", "ready", "discarded"] = "new"
    line_id: int | None = None
    service_id: int | None = None


class IdeaUpdate(IdeaIn):
    """Solo cambia lo que se envía: dos pantallas abiertas no se pisan los campos."""

    title: Titulo | None = None
    status: Literal["new", "evaluating", "ready", "discarded"] | None = None

    @model_validator(mode="after")
    def _no_vacios(self):
        if any(c in self.model_fields_set and getattr(self, c) is None for c in ("title", "status")):
            raise ValueError("El nombre y el estado no pueden quedar vacíos")
        return self


class ConvertirIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_type_id: int
    # Hace falta si la idea no tiene servicio.
    service_id: int | None = None
    # Manda sobre la del servicio, como en el alta de proyectos.
    area_id: int | None = None
    client_id: int | None = None
    name: Titulo | None = None
    admin_summary: _texto(240) | None = None
    repository_url: _texto(500) | None = None

    @field_validator("repository_url")
    @classmethod
    def github_url(cls, value: str | None) -> str | None:
        if not value:
            return None
        parsed = repo_de(value)
        if not parsed or parsed[1] in (".", ".."):
            raise ValueError("Usa la dirección https://github.com/propietario/repositorio")
        return f"https://github.com/{parsed[0]}/{parsed[1]}"


class IdeaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    problem: str | None
    stack: str | None
    prompt: str | None
    status: str
    line_id: int | None
    service_id: int | None
    project_id: int | None
    created_at: datetime
    updated_at: datetime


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


@router.get("", response_model=list[IdeaOut])
def listar(user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return db.scalars(select(ProjectIdea).where(ProjectIdea.organization_id == user.organization_id)
                      .order_by(ProjectIdea.id.desc()).limit(500)).all()


@router.post("", response_model=IdeaOut, status_code=status.HTTP_201_CREATED)
def crear(payload: IdeaIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    _comprobar(db, user, payload)
    # Sin línea, la pone `filtro_lineas`.
    idea = ProjectIdea(organization_id=user.organization_id, **_valores(payload))
    db.add(idea)
    db.flush()
    AuditService(db).record(user.organization_id, "project_idea.created", "project_ideas", str(idea.id), user.id)
    return idea


@router.put("/{idea_id}", response_model=IdeaOut)
def editar(idea_id: int, payload: IdeaUpdate, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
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


@router.delete("/{idea_id}", status_code=status.HTTP_204_NO_CONTENT)
def borrar(idea_id: int, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)) -> None:
    idea = _idea(db, user, idea_id)
    if idea.project_id is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya es un proyecto: no se borra")
    titulo = idea.title
    db.delete(idea)
    db.flush()
    AuditService(db).record(user.organization_id, "project_idea.deleted", "project_ideas", str(idea_id), user.id,
                            metadata_json=json.dumps({"title": titulo}))


@router.post("/{idea_id}/convert", response_model=IdeaOut, status_code=status.HTTP_201_CREATED)
def convertir(idea_id: int, payload: ConvertirIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    """El proyecto nace en planificación. La conversión restringida asigna al responsable.

    La ruta es del módulo Ideas, pero crea un proyecto: también hace falta ese módulo.
    """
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
