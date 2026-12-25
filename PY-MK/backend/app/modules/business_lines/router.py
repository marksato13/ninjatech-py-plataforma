"""Líneas de negocio y a quién se asignan.

Las gestiona solo el super_admin, que las tiene todas. El filtro de datos está en
`app/common/filtro_lineas.py`.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.business_lines import service
from app.modules.business_lines.schemas import (
    AccesoLineaIn,
    AccesoLineaOut,
    AlcanceOut,
    LineaIn,
    LineaOut,
    LineaPatch,
)

router = APIRouter(prefix="/business-lines", tags=["business-lines"])

_SUPER_ADMIN = require_roles(RoleCode.SUPER_ADMIN.value)


@router.get("/me", response_model=list[LineaOut])
def mis_lineas(
    user: CurrentUser = Depends(require_roles(*[r.value for r in service.EQUIPO])), db: Session = Depends(get_db)
):
    return service.mis_lineas(db, user)


@router.get("/", response_model=list[LineaOut])
def listar(user: CurrentUser = Depends(_SUPER_ADMIN), db: Session = Depends(get_db)):
    return service.listar(db, user)


@router.post("/", response_model=LineaOut, status_code=status.HTTP_201_CREATED)
def crear(payload: LineaIn, user: CurrentUser = Depends(_SUPER_ADMIN), db: Session = Depends(get_db)):
    return service.crear(db, user, payload)


@router.post("/catalog", response_model=list[LineaOut])
def cargar_catalogo(user: CurrentUser = Depends(_SUPER_ADMIN), db: Session = Depends(get_db)):
    """Añade las líneas del catálogo que falten. No modifica las que ya existen."""
    return service.cargar_catalogo(db, user)


@router.get("/access", response_model=list[AccesoLineaOut])
def accesos(user: CurrentUser = Depends(_SUPER_ADMIN), db: Session = Depends(get_db)):
    return service.accesos(db, user)


@router.get("/access/{user_id}/clients", response_model=AlcanceOut)
def alcance(user_id: int, user: CurrentUser = Depends(_SUPER_ADMIN), db: Session = Depends(get_db)):
    """Qué clientes alcanza una persona del equipo y por qué trabajo."""
    return service.alcance(db, user, user_id)


@router.put("/access/{user_id}", response_model=AccesoLineaOut)
def asignar(
    user_id: int, payload: AccesoLineaIn,
    user: CurrentUser = Depends(_SUPER_ADMIN), db: Session = Depends(get_db),
):
    """Sustituye las líneas de una persona por las enviadas."""
    return service.asignar(db, user, user_id, payload)


@router.patch("/{line_id}", response_model=LineaOut)
def editar(
    line_id: int, payload: LineaPatch,
    user: CurrentUser = Depends(_SUPER_ADMIN), db: Session = Depends(get_db),
):
    return service.editar(db, user, line_id, payload)
