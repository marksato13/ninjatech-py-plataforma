"""Datos de los repositorios de un proyecto y de los pedidos de acceso."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from app.modules.projects.github_sync import canonical_url
from app.plantillas.catalogo import stack


class RepositorioDatos(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]
    template_code: str | None = None

    @field_validator("template_code")
    @classmethod
    def _estructura(cls, v: str | None) -> str | None:
        if v is not None and stack(v) is None:
            raise ValueError("Esa estructura no está en el catálogo")
        return v


def _direccion(v: str) -> str:
    v = v.strip().rstrip("/")
    try:
        partes = urlsplit(v)
    except ValueError:
        raise ValueError("La dirección no es válida") from None
    if partes.scheme != "https" or not partes.hostname:
        raise ValueError("La dirección debe empezar por https://")
    # Un enlace con `?token=` guardaría la clave en la base y en la auditoría.
    if partes.username or partes.password or partes.query or partes.fragment:
        raise ValueError("La dirección no puede llevar usuario, contraseña ni parámetros")
    return canonical_url(v.removesuffix(".git"))


class RepositorioIn(RepositorioDatos):
    url: str = Field(max_length=500)

    @field_validator("url")
    @classmethod
    def _url(cls, v: str) -> str:
        return _direccion(v)


class RepositorioEditar(RepositorioDatos):
    url: str | None = Field(default=None, max_length=500)
    """Sin dirección se conserva la que tenía."""

    @field_validator("url")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        return None if v is None else _direccion(v)


class RepositorioOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    url: str
    template_code: str | None

    @field_validator("url")
    @classmethod
    def _actual_url(cls, value: str) -> str:
        return canonical_url(value)


_USUARIO_GITHUB = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$")


class PedidoIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    github_user: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=39)]
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None

    @field_validator("github_user")
    @classmethod
    def _usuario(cls, v: str) -> str:
        v = v.removeprefix("@")
        if not _USUARIO_GITHUB.match(v):
            raise ValueError("Ese no es un usuario de GitHub válido")
        return v


class PedidoRespuesta(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["concedido", "rechazado"]


class PedidoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    repository_id: int
    requested_by: int
    requester_name: str | None = None
    github_user: str
    note: str | None
    status: str
    resolved_at: datetime | None
    created_at: datetime
