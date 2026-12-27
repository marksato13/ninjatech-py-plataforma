"""Registro de horas en tareas y órdenes de trabajo (D-43).

    POST   /time-entries            anotar horas propias           (admin o colaborador)
    GET    /time-entries/mine       mis horas, con filtros         (admin o colaborador)
    PUT    /time-entries/{id}       corregir una anotación propia  (quien la anotó)
    DELETE /time-entries/{id}       quitar una anotación propia    (quien la anotó)
    GET    /time-entries/summary    total por persona y proyecto   (admin)

## Reglas

- El colaborador anota en las tareas y órdenes que tiene asignadas; el admin, en
  las de su organización que ve. Lo ajeno responde 404.
- Cada persona corrige y quita solo lo suyo, también el admin.
- Minutos mayores que cero; la suma de una persona en un día de Lima no pasa de
  24 h; no se anota un día que aún no llegó (422).
- Toda alta, corrección o retirada queda en la auditoría con el antes y el después.
- El cliente y el aliado no tienen acceso: son horas internas.
"""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.time_entries import service
from app.modules.time_entries.schemas import HorasIn, HorasOut, HorasUpdate, TotalHorasOut

router = APIRouter(prefix="/time-entries", tags=["time-entries"])

_EQUIPO = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
_ADMINS = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)


@router.post("", response_model=HorasOut, status_code=status.HTTP_201_CREATED)
def anotar(payload: HorasIn, user: CurrentUser = Depends(_EQUIPO), db: Session = Depends(get_db)):
    return service.anotar(db, user, payload)


@router.get("/mine", response_model=list[HorasOut])
def mis_horas(task_id: int | None = None, work_order_id: int | None = None, date_from: date | None = None,
              date_to: date | None = None, user: CurrentUser = Depends(_EQUIPO), db: Session = Depends(get_db)):
    return service.mis_horas(db, user, task_id, work_order_id, date_from, date_to)


@router.get("/summary", response_model=list[TotalHorasOut])
def resumen(project_id: int | None = None, date_from: date | None = None, date_to: date | None = None,
            user: CurrentUser = Depends(_ADMINS), db: Session = Depends(get_db)):
    return service.resumen(db, user, project_id, date_from, date_to)


@router.put("/{entry_id}", response_model=HorasOut)
def corregir(entry_id: int, payload: HorasUpdate, user: CurrentUser = Depends(_EQUIPO),
             db: Session = Depends(get_db)):
    return service.corregir(db, user, entry_id, payload)


@router.delete("/{entry_id}", response_model=HorasOut)
def quitar(entry_id: int, user: CurrentUser = Depends(_EQUIPO), db: Session = Depends(get_db)):
    """Devuelve lo quitado (no 204): el cliente HTTP del panel siempre espera JSON."""
    return service.quitar(db, user, entry_id)
