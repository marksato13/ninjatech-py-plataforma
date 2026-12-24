"""Repositorios de un proyecto. Los ve el equipo asignado; los cambian los admins.

    GET    /projects/{id}/repositories
    POST   /projects/{id}/repositories
    PUT    /projects/{id}/repositories/{repo_id}   nombre, dirección y estructura
    DELETE /projects/{id}/repositories/{repo_id}   quita el enlace; el repositorio no se toca

    GET    /projects/{id}/repositories/access-requests          admins: todos; el resto, los suyos
    POST   /projects/{id}/repositories/{repo_id}/access-requests quien ve el proyecto pide entrar
    PUT    /projects/{id}/repositories/access-requests/{req_id}  un admin lo marca concedido o rechazado

La invitación en GitHub la hace un admin a mano: la plataforma no guarda tokens de GitHub.
"""

from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Annotated, Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.project_repository import ProjectRepository
from app.db.models.repository_access_request import RepositoryAccessRequest
from app.db.models.user import User
from app.core.time_utils import utcnow
from app.modules.audit.services.audit_service import AuditService
from app.modules.projects.github_sync import canonical_url, repo_de
from app.plantillas.catalogo import stack

router = APIRouter(prefix="/projects", tags=["projects"])

_ADMIN = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
_EQUIPO = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)


class RepositorioDatos(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]
    template_code: str | None = None

    @field_validator("template_code")
    @classmethod
    def _estructura(cls, v: str | None) -> str | None:
        if v is not None and stack(v) is None:
            raise ValueError("Esa estructura no está en el catálogo")
        return v


def _direccion(v: str) -> str:
    v = v.strip().rstrip("/")
    try:
        partes = urlsplit(v)
    except ValueError:
        raise ValueError("La dirección no es válida") from None
    if partes.scheme != "https" or not partes.hostname:
        raise ValueError("La dirección debe empezar por https://")
    # Un enlace con `?token=` guardaría la clave en la base y en la auditoría.
    if partes.username or partes.password or partes.query or partes.fragment:
        raise ValueError("La dirección no puede llevar usuario, contraseña ni parámetros")
    return canonical_url(v.removesuffix(".git"))


class RepositorioIn(RepositorioDatos):
    url: str = Field(max_length=500)

    @field_validator("url")
    @classmethod
    def _url(cls, v: str) -> str:
        return _direccion(v)


class RepositorioEditar(RepositorioDatos):
    url: str | None = Field(default=None, max_length=500)
    """Sin dirección se conserva la que tenía."""

    @field_validator("url")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        return None if v is None else _direccion(v)


class RepositorioOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    url: str
    template_code: str | None

    @field_validator("url")
    @classmethod
    def _actual_url(cls, value: str) -> str:
        return canonical_url(value)


def _check_duplicate(db: Session, project: Project, url: str, exclude_id: int | None = None) -> None:
    """El índice único cubre URLs idénticas, pero puede quedar un vínculo anterior al renombre."""
    if repo_de(url) is None:
        return
    query = select(ProjectRepository.url).where(
        ProjectRepository.project_id == project.id,
        ProjectRepository.organization_id == project.organization_id,
    )
    if exclude_id is not None:
        query = query.where(ProjectRepository.id != exclude_id)
    key = canonical_url(url).lower()
    if any(canonical_url(old).lower() == key for old in db.scalars(query)):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ese repositorio ya está en el proyecto")


def _repo(db: Session, p: Project, repo_id: int) -> ProjectRepository:
    repo = db.scalar(select(ProjectRepository).where(ProjectRepository.id == repo_id, ProjectRepository.project_id == p.id)
                     .with_for_update())
    if repo is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Repositorio no encontrado")
    return repo


def _proyecto(db: Session, user: CurrentUser, project_id: int) -> Project:
    q = select(Project).where(Project.id == project_id, Project.organization_id == user.organization_id)
    if user.role == RoleCode.COLLABORATOR.value:
        q = q.where(Project.id.in_(select(ProjectMember.project_id).where(ProjectMember.user_id == user.id)))
    p = db.scalar(q)
    if p is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Proyecto no encontrado")
    return p


@router.get("/{project_id}/repositories", response_model=list[RepositorioOut])
def listar(project_id: int, user: CurrentUser = Depends(_EQUIPO), db: Session = Depends(get_db)):
    p = _proyecto(db, user, project_id)
    return db.scalars(select(ProjectRepository).where(ProjectRepository.project_id == p.id).order_by(ProjectRepository.id)).all()


@router.post("/{project_id}/repositories", response_model=RepositorioOut, status_code=status.HTTP_201_CREATED)
def crear(project_id: int, payload: RepositorioIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    p = _proyecto(db, user, project_id)
    _check_duplicate(db, p, payload.url)
    repo = ProjectRepository(organization_id=user.organization_id, project_id=p.id, **payload.model_dump())
    db.add(repo)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Ese repositorio ya está en el proyecto") from None
    AuditService(db).record(user.organization_id, "project_repository.created", "project_repositories", str(repo.id), user.id,
                            metadata_json=json.dumps({"project_id": p.id, "url": repo.url}))
    return repo


@router.put("/{project_id}/repositories/{repo_id}", response_model=RepositorioOut)
def editar(project_id: int, repo_id: int, payload: RepositorioEditar, user: CurrentUser = Depends(_ADMIN),
           db: Session = Depends(get_db)):
    p = _proyecto(db, user, project_id)
    repo = _repo(db, p, repo_id)
    antes = repo.url
    if payload.url is not None and payload.url != antes:
        _check_duplicate(db, p, payload.url, repo_id)
    repo.name, repo.template_code = payload.name, payload.template_code
    if payload.url is not None:
        repo.url = payload.url
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Ese repositorio ya está en el proyecto") from None
    salida = RepositorioOut.model_validate(repo)
    datos = {"project_id": p.id, "template_code": repo.template_code}
    if repo.url != antes:
        datos |= {"url_antes": antes, "url": repo.url}
    AuditService(db).record(user.organization_id, "project_repository.updated", "project_repositories", str(repo.id), user.id,
                            metadata_json=json.dumps(datos))
    return salida


@router.delete("/{project_id}/repositories/{repo_id}", status_code=status.HTTP_204_NO_CONTENT)
def quitar(project_id: int, repo_id: int, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)) -> None:
    p = _proyecto(db, user, project_id)
    repo = _repo(db, p, repo_id)
    datos = {"project_id": p.id, "url": repo.url}
    db.delete(repo)
    db.flush()
    AuditService(db).record(user.organization_id, "project_repository.deleted", "project_repositories", str(repo_id), user.id,
                            metadata_json=json.dumps(datos))


# ── Pedir acceso ──────────────────────────────────────────────────────────

_USUARIO_GITHUB = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$")


class PedidoIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    github_user: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=39)]
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None

    @field_validator("github_user")
    @classmethod
    def _usuario(cls, v: str) -> str:
        v = v.removeprefix("@")
        if not _USUARIO_GITHUB.match(v):
            raise ValueError("Ese no es un usuario de GitHub válido")
        return v


class PedidoRespuesta(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["concedido", "rechazado"]


class PedidoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    repository_id: int
    requested_by: int
    requester_name: str | None = None
    github_user: str
    note: str | None
    status: str
    resolved_at: datetime | None
    created_at: datetime


def _salida(db: Session, pedido: RepositoryAccessRequest) -> PedidoOut:
    out = PedidoOut.model_validate(pedido)
    out.requester_name = db.scalar(select(User.full_name).where(User.id == pedido.requested_by,
                                                                 User.organization_id == pedido.organization_id))
    return out


@router.get("/{project_id}/repositories/access-requests", response_model=list[PedidoOut])
def pedidos(project_id: int, user: CurrentUser = Depends(_EQUIPO), db: Session = Depends(get_db)):
    p = _proyecto(db, user, project_id)
    q = select(RepositoryAccessRequest).where(RepositoryAccessRequest.project_id == p.id,
                                              RepositoryAccessRequest.organization_id == user.organization_id)
    if user.role not in (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value):
        q = q.where(RepositoryAccessRequest.requested_by == user.id)
    return [_salida(db, x) for x in db.scalars(q.order_by(RepositoryAccessRequest.id.desc())).all()]


@router.post("/{project_id}/repositories/{repo_id}/access-requests", response_model=PedidoOut,
             status_code=status.HTTP_201_CREATED)
def pedir(project_id: int, repo_id: int, payload: PedidoIn, user: CurrentUser = Depends(_EQUIPO),
          db: Session = Depends(get_db)):
    p = _proyecto(db, user, project_id)
    repo = _repo(db, p, repo_id)
    abierto = db.scalar(select(RepositoryAccessRequest.id).where(
        RepositoryAccessRequest.repository_id == repo.id, RepositoryAccessRequest.requested_by == user.id,
        RepositoryAccessRequest.status == "pendiente"))
    if abierto is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya pediste acceso a este repositorio; espera la respuesta")
    pedido = RepositoryAccessRequest(organization_id=user.organization_id, project_id=p.id, repository_id=repo.id,
                                     requested_by=user.id, github_user=payload.github_user, note=payload.note or None,
                                     status="pendiente")
    db.add(pedido)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya pediste acceso a este repositorio; espera la respuesta") from None
    AuditService(db).record(user.organization_id, "repository_access.requested", "repository_access_requests",
                            str(pedido.id), user.id,
                            metadata_json=json.dumps({"project_id": p.id, "repository_id": repo.id,
                                                      "github_user": pedido.github_user}))
    return _salida(db, pedido)


@router.put("/{project_id}/repositories/access-requests/{req_id}", response_model=PedidoOut)
def responder(project_id: int, req_id: int, payload: PedidoRespuesta, user: CurrentUser = Depends(_ADMIN),
              db: Session = Depends(get_db)):
    p = _proyecto(db, user, project_id)
    pedido = db.scalar(select(RepositoryAccessRequest).where(
        RepositoryAccessRequest.id == req_id, RepositoryAccessRequest.project_id == p.id,
        RepositoryAccessRequest.organization_id == user.organization_id).with_for_update())
    if pedido is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pedido no encontrado")
    if pedido.status != "pendiente":
        raise HTTPException(status.HTTP_409_CONFLICT, "Ese pedido ya tiene respuesta")
    pedido.status, pedido.resolved_by, pedido.resolved_at = payload.status, user.id, utcnow()
    db.flush()
    AuditService(db).record(user.organization_id, f"repository_access.{payload.status}", "repository_access_requests",
                            str(pedido.id), user.id,
                            metadata_json=json.dumps({"project_id": p.id, "repository_id": pedido.repository_id}))
    return _salida(db, pedido)
