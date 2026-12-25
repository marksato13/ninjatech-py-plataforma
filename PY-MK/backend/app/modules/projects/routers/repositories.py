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

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.projects.schemas.repository import (
    PedidoIn,
    PedidoOut,
    PedidoRespuesta,
    RepositorioEditar,
    RepositorioIn,
    RepositorioOut,
)
from app.modules.projects.services import project_repository_service as service

router = APIRouter(prefix="/projects", tags=["projects"])

_ADMIN = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
_EQUIPO = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)


@router.get("/{project_id}/repositories", response_model=list[RepositorioOut])
def listar(project_id: int, user: CurrentUser = Depends(_EQUIPO), db: Session = Depends(get_db)):
    return service.listar(db, user, project_id)


@router.post("/{project_id}/repositories", response_model=RepositorioOut, status_code=status.HTTP_201_CREATED)
def crear(project_id: int, payload: RepositorioIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.crear(db, user, project_id, payload)


@router.put("/{project_id}/repositories/{repo_id}", response_model=RepositorioOut)
def editar(project_id: int, repo_id: int, payload: RepositorioEditar, user: CurrentUser = Depends(_ADMIN),
           db: Session = Depends(get_db)):
    return service.editar(db, user, project_id, repo_id, payload)


@router.delete("/{project_id}/repositories/{repo_id}", status_code=status.HTTP_204_NO_CONTENT)
def quitar(project_id: int, repo_id: int, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)) -> None:
    return service.quitar(db, user, project_id, repo_id)


@router.get("/{project_id}/repositories/access-requests", response_model=list[PedidoOut])
def pedidos(project_id: int, user: CurrentUser = Depends(_EQUIPO), db: Session = Depends(get_db)):
    return service.pedidos(db, user, project_id)


@router.post("/{project_id}/repositories/{repo_id}/access-requests", response_model=PedidoOut,
             status_code=status.HTTP_201_CREATED)
def pedir(project_id: int, repo_id: int, payload: PedidoIn, user: CurrentUser = Depends(_EQUIPO),
          db: Session = Depends(get_db)):
    return service.pedir(db, user, project_id, repo_id, payload)


@router.put("/{project_id}/repositories/access-requests/{req_id}", response_model=PedidoOut)
def responder(project_id: int, req_id: int, payload: PedidoRespuesta, user: CurrentUser = Depends(_ADMIN),
              db: Session = Depends(get_db)):
    return service.responder(db, user, project_id, req_id, payload)
