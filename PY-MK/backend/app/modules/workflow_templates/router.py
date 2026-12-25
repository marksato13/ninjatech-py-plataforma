"""Procedimientos versionados. Los leen los admins; los cambia el super_admin.

    GET    /workflow-templates                  versiones con sus pasos
    GET    /workflow-templates/stacks           estructuras de repositorio del catálogo (también colaboradores)
    POST   /workflow-templates/catalog          traer del catálogo lo que falte, en borrador
    POST   /workflow-templates                  crear la versión 1 de un procedimiento
    PUT    /workflow-templates/{id}             editar un borrador (se envía completo)
    POST   /workflow-templates/{id}/versions    abrir la versión siguiente, copiando esta
    POST   /workflow-templates/{id}/publish     publicar: retira la publicada anterior
    POST   /workflow-templates/{id}/retire      retirar una publicada
    DELETE /workflow-templates/{id}             quitar un borrador
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.workflow_templates import service
from app.modules.workflow_templates.schemas import PlantillaDatos, PlantillaIn, PlantillaOut, StackOut

router = APIRouter(prefix="/workflow-templates", tags=["workflow-templates"])

_ADMIN = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
_EQUIPO = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
_SUPER = require_roles(RoleCode.SUPER_ADMIN.value)


@router.get("", response_model=list[PlantillaOut])
def listar(user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.listar(db, user)


@router.get("/stacks", response_model=list[StackOut])
def listar_stacks(_: CurrentUser = Depends(_EQUIPO)):
    return service.listar_stacks()


@router.post("/catalog", response_model=list[PlantillaOut])
def traer_catalogo(user: CurrentUser = Depends(_SUPER), db: Session = Depends(get_db)):
    """Solo añade los códigos que no existen; nunca toca los que ya hay."""
    return service.traer_catalogo(db, user)


@router.post("", response_model=PlantillaOut, status_code=status.HTTP_201_CREATED)
def crear(payload: PlantillaIn, user: CurrentUser = Depends(_SUPER), db: Session = Depends(get_db)):
    return service.crear(db, user, payload)


@router.put("/{version_id}", response_model=PlantillaOut)
def editar(version_id: int, payload: PlantillaDatos, user: CurrentUser = Depends(_SUPER), db: Session = Depends(get_db)):
    return service.editar(db, user, version_id, payload)


@router.post("/{version_id}/versions", response_model=PlantillaOut, status_code=status.HTTP_201_CREATED)
def siguiente(version_id: int, user: CurrentUser = Depends(_SUPER), db: Session = Depends(get_db)):
    return service.siguiente(db, user, version_id)


@router.post("/{version_id}/publish", response_model=PlantillaOut)
def publicar(version_id: int, user: CurrentUser = Depends(_SUPER), db: Session = Depends(get_db)):
    return service.publicar(db, user, version_id)


@router.post("/{version_id}/retire", response_model=PlantillaOut)
def retirar(version_id: int, user: CurrentUser = Depends(_SUPER), db: Session = Depends(get_db)):
    return service.retirar(db, user, version_id)


@router.delete("/{version_id}", status_code=status.HTTP_204_NO_CONTENT)
def quitar(version_id: int, user: CurrentUser = Depends(_SUPER), db: Session = Depends(get_db)) -> None:
    return service.quitar(db, user, version_id)
