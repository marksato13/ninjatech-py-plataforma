"""Soluciones: qué proyectos y posibles clientes van juntos. Solo admins.

    GET  /solutions                       soluciones con sus proyectos y posibles clientes
    POST /solutions                       crear
    PUT  /solutions/{id}                  nombre, descripción, activa
    PUT  /solutions/{id}/items            qué proyectos y posibles clientes tiene
    POST /solutions/{id}/prospects        registrar un posible cliente aquí
    GET  /solutions/related/{project_id}  proyectos relacionados: misma empresa o misma solución

Un posible cliente es un lead: hay una sola lista. Relacionar no da acceso a
nada ni lo ve el cliente.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.solutions import service
from app.modules.solutions.schemas import (
    ElementosIn,
    PosibleClienteIn,
    RelacionadosOut,
    SolucionIn,
    SolucionOut,
)

router = APIRouter(prefix="/solutions", tags=["solutions"])

_ADMIN = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)


@router.get("", response_model=list[SolucionOut])
def listar(user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.listar(db, user)


@router.post("", response_model=SolucionOut, status_code=status.HTTP_201_CREATED)
def crear(payload: SolucionIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.crear(db, user, payload)


@router.put("/{solution_id}", response_model=SolucionOut)
def editar(solution_id: int, payload: SolucionIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.editar(db, user, solution_id, payload)


@router.put("/{solution_id}/items", response_model=SolucionOut)
def relacionar(solution_id: int, payload: ElementosIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.relacionar(db, user, solution_id, payload)


@router.post("/{solution_id}/prospects", response_model=SolucionOut, status_code=status.HTTP_201_CREATED)
def registrar_posible(solution_id: int, payload: PosibleClienteIn, user: CurrentUser = Depends(_ADMIN),
                      db: Session = Depends(get_db)):
    return service.registrar_posible(db, user, solution_id, payload)


@router.get("/related/{project_id}", response_model=RelacionadosOut)
def relacionados(project_id: int, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.relacionados(db, user, project_id)
