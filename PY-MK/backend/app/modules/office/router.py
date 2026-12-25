"""La oficina virtual: quién está, en qué, con qué equipo y con qué herramienta.

Dos operaciones y nada más:

* `GET  /office`     — la planta entera, para dibujarla.
* `PUT  /office/me`  — cada quien edita lo suyo, y solo lo suyo.

No hay un PUT por id a propósito. Que un admin pueda poner a otro "jugando"
convierte la oficina en un tablero de vigilancia, que es justo lo contrario
de lo que debe ser: un sitio donde se ve quién está disponible.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user
from app.common.deps.database import get_db
from app.modules.office import service
from app.modules.office.schemas import PresenciaOut, OficinaOut, PresenciaIn, LatidoIn, LatidoOut

router = APIRouter(prefix="/office", tags=["office"])


@router.get("", response_model=OficinaOut)
def ver_oficina(
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OficinaOut:
    """La planta que le toca ver a quien pregunta.

    Solo gente activa: una oficina llena de sillas de quien ya no está no
    informa de nada.

    Y solo gente visible: la oficina respeta el filtro por línea igual que el
    resto de la plataforma. Tentaba enseñar la planta entera —se ve mejor—,
    pero sería la única pantalla por la que se averigua quién trabaja en la
    otra línea. Quien lo ve todo sigue viéndolo todo.
    """
    return service.ver_oficina(db, user)


@router.post("/heartbeat", response_model=LatidoOut)
def latido(
    payload: LatidoIn,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> LatidoOut:
    """«Sigo aquí, y estoy en esta pantalla».

    Lo manda la propia pantalla cada pocos segundos. Quien deja de mandarlo
    sale de la planta solo, sin que nadie tenga que marcarse la salida.
    """
    return service.latido(db, user, payload)


@router.put("/me", response_model=PresenciaOut)
def editar_lo_mio(
    payload: PresenciaIn,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PresenciaOut:
    return service.editar_lo_mio(db, user, payload)
