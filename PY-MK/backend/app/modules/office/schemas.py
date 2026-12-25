"""Entradas y salidas de la oficina virtual."""

from __future__ import annotations

import re

from pydantic import BaseModel, Field, field_validator

from app.db.models.office_presence import ELEGIBLES, EQUIPOS, ESTADOS, HERRAMIENTAS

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


class LatidoIn(BaseModel):
    path: str | None = Field(default=None, max_length=200)
    """La pantalla en la que está. Se traduce a estado y se tira.

    No se guarda: lo único que queda es el estado resultante y el instante del
    latido, los dos sobrescritos. La oficina dice quién está ahora, no por
    dónde anduvo cada quien."""


class LatidoOut(BaseModel):
    status: str
    """El estado que ha quedado, para que la pantalla no tenga que recargar."""
