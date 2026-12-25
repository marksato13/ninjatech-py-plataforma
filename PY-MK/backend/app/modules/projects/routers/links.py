"""Relaciones entre proyectos. Solo admins; no dan acceso a nada ni las ve el cliente.

Una relación se guarda en un sentido y se lee en los dos: si A es la migración de B,
en B aparece «Se migra con A».
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.projects.schemas.link import RelacionIn, RelacionOut
from app.modules.projects.services import project_link_service as service

router = APIRouter(prefix="/projects", tags=["projects"])

_ADMIN = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)


@router.get("/{project_id}/links", response_model=list[RelacionOut])
def listar(project_id: int, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.listar(db, user, project_id)


@router.post("/{project_id}/links", response_model=RelacionOut, status_code=status.HTTP_201_CREATED)
def crear(project_id: int, payload: RelacionIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.crear(db, user, project_id, payload)


@router.delete("/{project_id}/links/{link_id}", status_code=status.HTTP_204_NO_CONTENT)
def quitar(project_id: int, link_id: int, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.quitar(db, user, project_id, link_id)
