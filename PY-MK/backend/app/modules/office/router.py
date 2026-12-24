"""La oficina virtual: quién está, en qué, con qué equipo y con qué herramienta.

Dos operaciones y nada más:

* `GET  /office`     — la planta entera, para dibujarla.
* `PUT  /office/me`  — cada quien edita lo suyo, y solo lo suyo.

No hay un PUT por id a propósito. Que un admin pueda poner a otro "jugando"
convierte la oficina en un tablero de vigilancia, que es justo lo contrario
de lo que debe ser: un sitio donde se ve quién está disponible.
"""

from __future__ import annotations

import re

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user
from app.common.deps.database import get_db
from app.common.filtro_lineas import limite
from app.core.time_utils import utcnow
from app.db.models.office_presence import (
    ELEGIBLES,
    EQUIPOS,
    ESTADOS,
    HERRAMIENTAS,
    OfficePresence,
    estado_de_ruta,
)
from app.db.models.user import User

router = APIRouter(prefix="/office", tags=["office"])

_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")


class PresenciaOut(BaseModel):
    user_id: int
    full_name: str
    initials: str
    status: str
    """El estado que se dibuja: el manual si lo hay, si no el deducido."""
    chosen_status: str
    """Lo que esa persona fijó a mano, o `auto`. Solo le sirve a quien edita
    lo suyo, para que el desplegable enseñe su elección y no el resultado."""
    device_kind: str
    device_label: str | None
    tools: list[str]
    outfit_color: str
    hair_color: str
    seat: int | None


class OficinaOut(BaseModel):
    people: list[PresenciaOut]
    states: list[str] = Field(default_factory=lambda: list(ESTADOS))
    choosable_states: list[str] = Field(default_factory=lambda: list(ELEGIBLES))
    """Los que salen en el desplegable. `conectado` y `ausente` no están: esos
    los decide el latido, no la persona."""
    devices: list[str] = Field(default_factory=lambda: list(EQUIPOS))
    tool_catalog: list[str] = Field(default_factory=lambda: list(HERRAMIENTAS))


class PresenciaIn(BaseModel):
    """Todo opcional: la pantalla manda solo lo que cambió.

    `None` significa «no lo toques», y para borrar la etiqueta del equipo se
    manda cadena vacía. Son cosas distintas y conviene que se distingan.
    """

    status: str | None = None
    device_kind: str | None = None
    device_label: str | None = Field(default=None, max_length=60)
    tools: list[str] | None = None
    outfit_color: str | None = None
    hair_color: str | None = None

    @field_validator("status")
    @classmethod
    def _estado_elegible(cls, v: str | None) -> str | None:
        # Contra ELEGIBLES y no contra ESTADOS: `conectado` y `ausente` salen
        # del latido, y dejar que alguien se ponga «ausente» a mano daría una
        # planta donde nadie está aunque estén todos.
        if v is not None and v not in ELEGIBLES:
            raise ValueError(f"estado desconocido: {v}")
        return v

    @field_validator("device_kind")
    @classmethod
    def _equipo_conocido(cls, v: str | None) -> str | None:
        if v is not None and v not in EQUIPOS:
            raise ValueError(f"equipo desconocido: {v}")
        return v

    @field_validator("tools")
    @classmethod
    def _herramientas_conocidas(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return None
        desconocidas = [t for t in v if t not in HERRAMIENTAS]
        if desconocidas:
            raise ValueError(f"herramientas desconocidas: {', '.join(desconocidas)}")
        # Se ordena y se quitan repetidas: así dos ediciones con las mismas
        # herramientas en otro orden no producen filas distintas.
        return sorted(set(v))

    @field_validator("outfit_color", "hair_color")
    @classmethod
    def _color_valido(cls, v: str | None) -> str | None:
        if v is not None and not _COLOR.match(v):
            raise ValueError("el color va en formato #rrggbb")
        return v


def _iniciales(nombre: str) -> str:
    partes = [p for p in (nombre or "").split() if p]
    if not partes:
        return "?"
    if len(partes) == 1:
        return partes[0][:2].upper()
    return (partes[0][0] + partes[-1][0]).upper()


def _de_fila(user: User, p: OfficePresence | None) -> PresenciaOut:
    """Sin fila propia se devuelven los valores por defecto.

    Así la oficina se dibuja entera desde el primer día, sin obligar a nadie
    a configurarse antes de aparecer.
    """
    return PresenciaOut(
        user_id=user.id,
        full_name=user.full_name or user.email,
        initials=_iniciales(user.full_name or user.email),
        status=p.estado_efectivo if p else "ausente",
        chosen_status=p.status if p else "auto",
        device_kind=p.device_kind if p else "ninguno",
        device_label=p.device_label if p else None,
        tools=[t for t in (p.tools.split(",") if p and p.tools else []) if t],
        outfit_color=p.outfit_color if p else "#3b82f6",
        hair_color=p.hair_color if p else "#2b1d12",
        seat=p.seat if p else None,
    )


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
    usuarios = list(db.scalars(
        select(User).where(
            User.organization_id == user.organization_id,
            User.is_active.is_(True),
        ).order_by(User.id)
    ).all())
    if (lim := limite(db)) is not None:
        visibles = set(db.scalars(lim.personas()))
        usuarios = [u for u in usuarios if u.id in visibles]

    filas = {
        p.user_id: p
        for p in db.scalars(
            select(OfficePresence).where(OfficePresence.organization_id == user.organization_id)
        ).all()
    }
    return OficinaOut(people=[_de_fila(u, filas.get(u.id)) for u in usuarios])


class LatidoIn(BaseModel):
    path: str | None = Field(default=None, max_length=200)
    """La pantalla en la que está. Se traduce a estado y se tira.

    No se guarda: lo único que queda es el estado resultante y el instante del
    latido, los dos sobrescritos. La oficina dice quién está ahora, no por
    dónde anduvo cada quien."""


class LatidoOut(BaseModel):
    status: str
    """El estado que ha quedado, para que la pantalla no tenga que recargar."""


def _mi_fila(db: Session, user: CurrentUser) -> OfficePresence:
    """La de quien llama. Si dos pestañas la crean a la vez, la segunda usa la de la primera."""
    buscar = select(OfficePresence).where(OfficePresence.user_id == user.id)
    fila = db.scalar(buscar)
    if fila is None:
        try:
            with db.begin_nested():
                fila = OfficePresence(organization_id=user.organization_id, user_id=user.id)
                db.add(fila)
        except IntegrityError:
            fila = db.scalars(buscar).one()
    return fila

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
    fila = _mi_fila(db, user)

    fila.auto_status = estado_de_ruta(payload.path)
    fila.last_seen_at = utcnow()
    db.commit()
    db.refresh(fila)
    return LatidoOut(status=fila.estado_efectivo)


@router.put("/me", response_model=PresenciaOut)
def editar_lo_mio(
    payload: PresenciaIn,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PresenciaOut:
    fila = _mi_fila(db, user)

    if payload.status is not None:
        fila.status = payload.status
    if payload.device_kind is not None:
        fila.device_kind = payload.device_kind
    if payload.device_label is not None:
        fila.device_label = payload.device_label.strip() or None
    if payload.tools is not None:
        fila.tools = ",".join(payload.tools)
    if payload.outfit_color is not None:
        fila.outfit_color = payload.outfit_color
    if payload.hair_color is not None:
        fila.hair_color = payload.hair_color

    db.commit()
    db.refresh(fila)

    yo = db.get(User, user.id)
    return _de_fila(yo, fila)
