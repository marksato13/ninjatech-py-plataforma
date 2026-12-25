"""Líneas de negocio, a quién se asignan y qué clientes alcanza cada persona."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Nombre = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]


class LineaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9-]{1,29}$")]
    name: Nombre
    description: str | None = Field(default=None, max_length=255)
    family: Literal["sec", "dev"] | None = None


class LineaPatch(BaseModel):
    """El código no cambia: es la referencia estable."""

    model_config = ConfigDict(extra="forbid")

    name: Nombre | None = None
    description: str | None = Field(default=None, max_length=255)
    family: Literal["sec", "dev"] | None = None
    is_active: bool | None = None


class LineaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str
    description: str | None
    family: str | None
    is_active: bool


class AccesoLineaOut(BaseModel):
    user_id: int
    full_name: str
    email: str
    role_code: str
    is_active: bool
    all_lines: bool
    line_ids: list[int]


class ClienteVisibleOut(BaseModel):
    id: int
    company_name: str
    reasons: list[str]


class AlcanceOut(BaseModel):
    """`all_clients`: super_admin y admins con todas las líneas."""

    user_id: int
    all_clients: bool
    clients: list[ClienteVisibleOut]


class AccesoLineaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    line_ids: list[int] = Field(max_length=100)
