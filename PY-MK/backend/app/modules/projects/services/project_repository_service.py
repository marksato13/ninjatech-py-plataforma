"""Reglas de los repositorios de un proyecto y de quién pide entrar en ellos."""

from __future__ import annotations

import json

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.time_utils import utcnow
from app.db.models.enums import RoleCode
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.project_repository import ProjectRepository
from app.db.models.repository_access_request import RepositoryAccessRequest
from app.db.models.user import User
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.projects.github_sync import canonical_url, repo_de
from app.modules.projects.schemas.repository import (
    PedidoIn,
    PedidoOut,
    PedidoRespuesta,
    RepositorioEditar,
    RepositorioIn,
    RepositorioOut,
)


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


def _salida(db: Session, pedido: RepositoryAccessRequest) -> PedidoOut:
    out = PedidoOut.model_validate(pedido)
    out.requester_name = db.scalar(select(User.full_name).where(User.id == pedido.requested_by,
                                                                 User.organization_id == pedido.organization_id))
    return out


def listar(db: Session, user: CurrentUser, project_id: int):
    p = _proyecto(db, user, project_id)
    return db.scalars(select(ProjectRepository).where(ProjectRepository.project_id == p.id).order_by(ProjectRepository.id)).all()


def crear(db: Session, user: CurrentUser, project_id: int, payload: RepositorioIn):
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


def editar(
    db: Session,
    user: CurrentUser,
    project_id: int,
    repo_id: int,
    payload: RepositorioEditar,
):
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


def quitar(db: Session, user: CurrentUser, project_id: int, repo_id: int) -> None:
    p = _proyecto(db, user, project_id)
    repo = _repo(db, p, repo_id)
    datos = {"project_id": p.id, "url": repo.url}
    db.delete(repo)
    db.flush()
    AuditService(db).record(user.organization_id, "project_repository.deleted", "project_repositories", str(repo_id), user.id,
                            metadata_json=json.dumps(datos))


def pedidos(db: Session, user: CurrentUser, project_id: int):
    p = _proyecto(db, user, project_id)
    q = select(RepositoryAccessRequest).where(RepositoryAccessRequest.project_id == p.id,
                                              RepositoryAccessRequest.organization_id == user.organization_id)
    if user.role not in (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value):
        q = q.where(RepositoryAccessRequest.requested_by == user.id)
    return [_salida(db, x) for x in db.scalars(q.order_by(RepositoryAccessRequest.id.desc())).all()]


def pedir(db: Session, user: CurrentUser, project_id: int, repo_id: int, payload: PedidoIn):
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


def responder(
    db: Session,
    user: CurrentUser,
    project_id: int,
    req_id: int,
    payload: PedidoRespuesta,
):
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
