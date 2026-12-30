"""Avisos del cliente en el portal (D-45).

    GET  /client-notices            lo que cambió en las cosas del cliente, con su marca de leído
    POST /client-notices/read       marca como leídos los avisos indicados
    POST /client-notices/read-all   marca como leídos todos los avisos de ahora

Solo para el cliente. Las reglas están en `service.py`.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.client_notices import service
from app.modules.client_notices.schemas import ClientNoticeList, ClientNoticeReadIn

router = APIRouter(prefix="/client-notices", tags=["client-notices"])
_cliente = require_roles(RoleCode.CLIENT.value)


@router.get("", response_model=ClientNoticeList)
def list_client_notices(current_user: CurrentUser = Depends(_cliente), db: Session = Depends(get_db)):
    return service.listar(db, current_user)


@router.post("/read", response_model=ClientNoticeList)
def read_client_notices(payload: ClientNoticeReadIn, current_user: CurrentUser = Depends(_cliente),
                        db: Session = Depends(get_db)):
    return service.marcar(db, current_user, payload.keys)


@router.post("/read-all", response_model=ClientNoticeList)
def read_all_client_notices(current_user: CurrentUser = Depends(_cliente), db: Session = Depends(get_db)):
    return service.marcar(db, current_user, None)
