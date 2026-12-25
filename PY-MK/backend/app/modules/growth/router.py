"""Niveles del colaborador.

    GET    /growth/levels                 los niveles y lo que pide cada uno
    GET    /growth/me                     mi nivel y mi progreso
    GET    /growth/team                   admin: el progreso de cada colaborador
    GET    /growth/pending-tasks          admin: tareas hechas sin validar
    POST   /growth/tasks/{id}/review      admin: validar una tarea hecha
    DELETE /growth/reviews/{id}           admin: deshacer una validación
    POST   /growth/team/{user_id}/promote admin: subir al nivel siguiente
    PUT    /growth/team/{user_id}/level   super_admin: corregir el nivel, con motivo

Los puntos se calculan en cada lectura: nada que sincronizar. Cumplir los
requisitos no sube a nadie solo: lo decide una persona. Cada colaborador ve lo
suyo; no hay tabla de posiciones entre compañeros.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.growth import service
from app.modules.growth.schemas import (
    CorregirIn,
    MiProgresoOut,
    NivelOut,
    ProgresoOut,
    SubirIn,
    TareaPendienteOut,
    ValidacionOut,
    ValidarIn,
)

router = APIRouter(prefix="/growth", tags=["growth"])

_EQUIPO = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
_ADMIN = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
_SUPER_ADMIN = require_roles(RoleCode.SUPER_ADMIN.value)
_COLABORADOR = require_roles(RoleCode.COLLABORATOR.value)


@router.get("/levels", response_model=list[NivelOut])
def niveles(_: CurrentUser = Depends(_EQUIPO)):
    return service.niveles()


@router.get("/me", response_model=MiProgresoOut)
def mi_progreso(user: CurrentUser = Depends(_COLABORADOR), db: Session = Depends(get_db)):
    return service.mi_progreso(db, user)


@router.get("/team", response_model=list[ProgresoOut])
def equipo(user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.equipo(db, user)


@router.get("/pending-tasks", response_model=list[TareaPendienteOut])
def pendientes(user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.pendientes(db, user)


@router.post("/tasks/{task_id}/review", response_model=ValidacionOut, status_code=status.HTTP_201_CREATED)
def validar(task_id: int, payload: ValidarIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.validar(db, user, task_id, payload)


@router.delete("/reviews/{review_id}", status_code=status.HTTP_204_NO_CONTENT)
def deshacer(review_id: int, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)) -> None:
    """Quita los puntos de una validación equivocada. El nivel ya dado no cambia."""
    return service.deshacer(db, user, review_id)


@router.post("/team/{user_id}/promote", response_model=ProgresoOut)
def subir(user_id: int, payload: SubirIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    return service.subir(db, user, user_id, payload)


@router.put("/team/{user_id}/level", response_model=ProgresoOut)
def corregir(user_id: int, payload: CorregirIn, user: CurrentUser = Depends(_SUPER_ADMIN), db: Session = Depends(get_db)):
    """Para un error o para quien entra con experiencia. Exige motivo, que el colaborador lee."""
    return service.corregir(db, user, user_id, payload)
