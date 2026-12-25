"""Datos de las evidencias de un proyecto, con la limpieza de sus enlaces."""

from __future__ import annotations

import re
from typing import Annotated, Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from app.common.texto_sin_claves import sin_secretos


# Un enlace compartido puede traer su clave en los parámetros: solo se admite el que señala una pantalla.
_PARAMETROS = {"node-id"}
Tipo = Literal["levantamiento", "requisitos", "prototipo", "diseno", "codigo", "pruebas", "despliegue", "entrega"]


class EvidenciaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Tipo
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=160)]
    url: str = Field(max_length=500)
    tool: Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)] | None = None
    requirement_code: Annotated[str, StringConstraints(strip_whitespace=True, max_length=20)] | None = None
    client_visible: bool = False

    @field_validator("title", "tool", "requirement_code")
    @classmethod
    def _limpio(cls, v: str | None) -> str | None:
        return sin_secretos(v)

    @field_validator("url")
    @classmethod
    def _url(cls, v: str) -> str:
        v = sin_secretos(v) or ""
        try:
            p = urlsplit(v)
            parametros = parse_qsl(p.query, keep_blank_values=True)
            p.port
        except ValueError:
            raise ValueError("La dirección no es válida") from None
        if p.scheme != "https" or not p.hostname or re.search(r"[\s\x00-\x1f]", v):
            raise ValueError("La dirección debe empezar por https://")
        if p.username is not None or p.password is not None or any(k not in _PARAMETROS for k, _ in parametros):
            raise ValueError("Quita de la dirección el usuario y lo que va después de «?»")
        if not re.fullmatch(r"[\w-]{0,80}", p.fragment):
            raise ValueError("Quita de la dirección lo que va después de «#»")
        return urlunsplit((p.scheme, p.netloc, p.path, urlencode(parametros), p.fragment))


class EvidenciaClienteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    kind: Tipo
    title: str
    url: str
    tool: str | None
    requirement_code: str | None


class EvidenciaEquipoOut(EvidenciaClienteOut):
    client_visible: bool
    can_edit: bool = False


class EvidenciasOut(BaseModel):
    can_add: bool
    can_share: bool
    items: list[EvidenciaEquipoOut | EvidenciaClienteOut]
