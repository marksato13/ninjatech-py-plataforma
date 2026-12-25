"""Menus editables por rol.

Tres lecturas y una escritura:

    GET  /navigation/public   sin sesion: la barra del sitio web
    GET  /navigation/me       con sesion: los menus del panel y del portal
    GET  /navigation/config   super_admin: la matriz completa, para editarla
    PUT  /navigation/config   super_admin: guardar cambios

Esto decide **que se muestra**, no que se permite. El motivo y el limite estan
en `app/core/navegacion.py`; en corto: el que manda sobre el acceso real es
`require_roles` en cada endpoint, y el editor ni siquiera deja mostrar una
opcion a un rol al que el backend no se la dejaria usar.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.navigation import service
from app.modules.navigation.schemas import CambiosIn

router = APIRouter(prefix="/navigation", tags=["navigation"])

_SUPER_ADMIN = require_roles(RoleCode.SUPER_ADMIN.value)


@router.get("/public")
def menu_publico(db: Session = Depends(get_db)) -> dict:
    return service.menu_publico(db)


@router.get("/me")
def mis_menus(
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return service.mis_menus(db, current_user)


@router.get("/config")
def leer_configuracion(
    current_user: CurrentUser = Depends(_SUPER_ADMIN),
    db: Session = Depends(get_db),
) -> dict:
    return service.leer_configuracion(db, current_user)


@router.put("/config")
def guardar_configuracion(
    payload: CambiosIn,
    current_user: CurrentUser = Depends(_SUPER_ADMIN),
    db: Session = Depends(get_db),
) -> dict:
    return service.guardar_configuracion(db, current_user, payload)
