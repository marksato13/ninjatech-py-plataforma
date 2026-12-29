"""Sistemas del cliente y sus entornos (35-P-01).

    GET    /client-systems                         listar (filtro ?client_id=)
    GET    /client-systems/{id}                    ficha con entornos
    POST   /client-systems                         crear                    (admin)
    PUT    /client-systems/{id}                    editar o cambiar estado  (admin)
    DELETE /client-systems/{id}                    quitar uno en construcción (admin)
    POST   /client-systems/{id}/environments       añadir entorno           (admin)
    PUT    /client-systems/environments/{env_id}   editar entorno           (admin)
    DELETE /client-systems/environments/{env_id}   quitar entorno           (admin)

## Quién ve qué

- **Admin / super admin:** todo lo de su organización; crea y edita.
- **Colaborador:** en lectura, los sistemas cuyo proyecto de origen tiene a él
  como miembro (la planificación dice "de los proyectos donde es miembro").
- **Cliente:** solo los suyos, SIN `repository_url` ni `secrets_location`, y
  solo los entornos marcados `visible_to_client`. Es otro esquema de salida,
  no un filtro sobre el mismo: lo interno no viaja.

Lo ajeno devuelve **404**, no 403: no se confirma que exista. El 403 es solo
para un rol que no puede gestionar.

## Borrar

Un sistema solo se quita mientras está `en_construccion` (se creó por error).
Uno que llegó a producción es historia: se marca `retirado` (409 si no). Al
quitarlo caen sus entornos, y la auditoría guarda cuántos eran.

## Secretos

Ninguno. `secrets_location` dice dónde están ("gestor de la empresa, entrada
X"); un valor con forma de clave, token o llave privada se rechaza con 422.
Las URL tampoco aceptan usuario ni contraseña embebidos.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user, require_roles
from app.db.models.enums import RoleCode
from app.modules.client_systems.maintenance import AgreementWrite, maintenance
from app.common.deps.database import get_db
from app.modules.client_systems import service
from app.modules.client_systems.schemas import EntornoIn, EntornoUpdate, SistemaIn, SistemaUpdate

_ADMIN_SLA = require_roles(RoleCode.ADMIN.value, RoleCode.SUPER_ADMIN.value)
router = APIRouter(prefix="/client-systems", tags=["client-systems"])


@router.get("", response_model=None)
def listar_sistemas(client_id: int | None = Query(default=None), user: CurrentUser = Depends(get_current_user),
                    db: Session = Depends(get_db)) -> dict:
    return service.listar_sistemas(db, user, client_id)


@router.get("/{system_id:int}", response_model=None)
def ver_sistema(system_id: int, user: CurrentUser = Depends(get_current_user),
                db: Session = Depends(get_db)) -> dict:
    return service.ver_sistema(db, user, system_id)


@router.post("", response_model=None, status_code=status.HTTP_201_CREATED)
def crear_sistema(payload: SistemaIn, user: CurrentUser = Depends(get_current_user),
                  db: Session = Depends(get_db)) -> dict:
    return service.crear_sistema(db, user, payload)


@router.put("/{system_id:int}", response_model=None)
def editar_sistema(system_id: int, payload: SistemaUpdate, user: CurrentUser = Depends(get_current_user),
                   db: Session = Depends(get_db)) -> dict:
    return service.editar_sistema(db, user, system_id, payload)


@router.delete("/{system_id:int}", response_model=None)
def quitar_sistema(system_id: int, user: CurrentUser = Depends(get_current_user),
                   db: Session = Depends(get_db)) -> dict:
    """Devuelve JSON (no 204): el cliente HTTP del panel siempre espera JSON."""
    return service.quitar_sistema(db, user, system_id)


@router.post("/{system_id:int}/environments", response_model=None, status_code=status.HTTP_201_CREATED)
def crear_entorno(system_id: int, payload: EntornoIn, user: CurrentUser = Depends(get_current_user),
                  db: Session = Depends(get_db)) -> dict:
    return service.crear_entorno(db, user, system_id, payload)


@router.put("/environments/{env_id}", response_model=None)
def editar_entorno(env_id: int, payload: EntornoUpdate, user: CurrentUser = Depends(get_current_user),
                   db: Session = Depends(get_db)) -> dict:
    return service.editar_entorno(db, user, env_id, payload)


@router.delete("/environments/{env_id}", response_model=None)
def quitar_entorno(env_id: int, user: CurrentUser = Depends(get_current_user),
                   db: Session = Depends(get_db)) -> dict:
    return service.quitar_entorno(db, user, env_id)


@router.get("/{system_id:int}/maintenance", response_model=None)
def ver_acuerdo(system_id: int, month: str = Query(pattern=r"^20[0-9]{2}-(0[1-9]|1[0-2])$"),
                user: CurrentUser = Depends(_ADMIN_SLA), db: Session = Depends(get_db)) -> dict:
    return maintenance(db, user, system_id, month)


@router.put("/{system_id:int}/maintenance", response_model=None)
def guardar_acuerdo(system_id: int, payload: AgreementWrite,
                    month: str = Query(pattern=r"^20[0-9]{2}-(0[1-9]|1[0-2])$"),
                    user: CurrentUser = Depends(_ADMIN_SLA), db: Session = Depends(get_db)) -> dict:
    return maintenance(db, user, system_id, month, payload)
