"""Alertas: umbrales, listado activo, barrido y aviso en vivo."""

from __future__ import annotations

import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.common import sesion_cookie
from app.common.deps.auth import CurrentUser, get_current_user, require_roles
from app.common.deps.database import get_db, turno_de_base
from app.common.filtro_lineas import aplicar as aplicar_lineas
from app.db.models.enums import RoleCode
from app.db.session import SessionLocal
from app.modules.alerts.schemas import (
    AlertItem,
    AlertRefreshResult,
    AlertThresholds,
    AlertThresholdsUpdate,
)
from app.modules.alerts.services import get_alert_thresholds, threshold_service
from app.modules.alerts.services.active_alerts_service import compute_active_alerts
from app.modules.alerts.services.refresh import refresh_organization

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/alerts", tags=["alerts"])


def read_alert_thresholds(
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> AlertThresholds:
    thresholds = get_alert_thresholds(db, current_user.organization_id)
    return AlertThresholds(**thresholds.__dict__)


def update_alert_thresholds(
    payload: AlertThresholdsUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> AlertThresholds:
    return threshold_service.update_alert_thresholds(db, current_user, payload)


router.add_api_route(
    "/thresholds", read_alert_thresholds, methods=["GET"], response_model=AlertThresholds
)
router.add_api_route(
    "/thresholds", update_alert_thresholds, methods=["PUT"], response_model=AlertThresholds
)


# ---------------------------------------------------------------------------
# 8.1 — GET /alerts/active
# ---------------------------------------------------------------------------


@router.get("/active", response_model=list[AlertItem])
def get_active_alerts(
    client_id: int | None = None,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[AlertItem]:
    return compute_active_alerts(db, current_user, client_id)


# ---------------------------------------------------------------------------
# 8.2 — POST /alerts/refresh
# ---------------------------------------------------------------------------

@router.post("/refresh", response_model=AlertRefreshResult)
def refresh_alerts(
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> AlertRefreshResult:
    """Aplica los umbrales de esta organización y registra quién solicitó el barrido."""
    return refresh_organization(db, current_user.organization_id, current_user.id)


# ---------------------------------------------------------------------------
# 02-P-05 — WebSocket de push para alertas críticas
# ---------------------------------------------------------------------------

_WS_POLL_SECONDS = 12
_WS_AUTH_SECONDS = 5
_ALLOWED_WS_ROLES = {
    RoleCode.SUPER_ADMIN.value,
    RoleCode.ADMIN.value,
    RoleCode.COLLABORATOR.value,
}


def _resolve_ws_user(token: str) -> CurrentUser | None:
    """Valida con get_current_user(), la misma regla que las rutas HTTP."""
    db = SessionLocal()
    try:
        user = get_current_user(token=token, db=db)
    except HTTPException:
        return None
    finally:
        db.close()
    return user if user.role in _ALLOWED_WS_ROLES else None


async def _usuario_del_token(token: str) -> CurrentUser | None:
    async with turno_de_base():
        return await run_in_threadpool(_resolve_ws_user, token)


async def _recibir_token(websocket: WebSocket) -> str | None:
    """Primer mensaje: {"type": "auth"}, con `token` si no es un navegador con cookie.

    El token no va en la URL porque las URLs quedan en registros e historiales.
    """
    try:
        mensaje = await asyncio.wait_for(websocket.receive_json(), _WS_AUTH_SECONDS)
    except (TimeoutError, ValueError, KeyError):
        return None
    if not isinstance(mensaje, dict) or mensaje.get("type") != "auth":
        return None
    if "token" not in mensaje:
        return sesion_cookie.leer_websocket(websocket)
    token = mensaje["token"]
    return token if isinstance(token, str) and token else None


def _alert_signature(alerts: list[AlertItem]) -> tuple:
    # created_at cambia en cada recálculo aunque nada haya cambiado
    # realmente -- se excluye de la firma para no emitir de más.
    return tuple(
        (a.type, a.entity_type, a.entity_id, a.severity, a.message) for a in alerts
    )


@router.websocket("/ws")
async def alerts_websocket(websocket: WebSocket, client_id: int | None = None):
    await websocket.accept()
    try:
        token = await _recibir_token(websocket)
    except WebSocketDisconnect:
        return
    current_user = await _usuario_del_token(token) if token else None
    if not current_user:
        await websocket.close(code=4401)
        return

    last_signature: tuple | None = None
    try:
        while True:
            async with turno_de_base():
                db = SessionLocal()
                try:
                    # Cada vuelta abre otra sesión: el límite se vuelve a calcular.
                    await run_in_threadpool(aplicar_lineas, db, current_user)
                    alerts = await run_in_threadpool(
                        compute_active_alerts, db, current_user, client_id
                    )
                finally:
                    db.close()

            signature = _alert_signature(alerts)
            if signature != last_signature:
                last_signature = signature
                await websocket.send_json(
                    {"type": "alerts", "data": [a.model_dump(mode="json") for a in alerts]}
                )
            await asyncio.sleep(_WS_POLL_SECONDS)
            # La sesión pudo cerrarse (contraseña nueva, cuenta desactivada).
            current_user = await _usuario_del_token(token)
            if not current_user:
                await websocket.close(code=4401)
                return
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("Error en /alerts/ws, cerrando conexión")
        try:
            await websocket.close(code=1011)
        except RuntimeError:
            pass
