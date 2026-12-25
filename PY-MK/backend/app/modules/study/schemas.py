"""Entradas y salidas de Formación."""

from __future__ import annotations

import re
from datetime import date, datetime
from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, Field, field_validator
from pydantic.json_schema import SkipJsonSchema

Linea = Literal["dev", "sec", "infra", "cloud", "automate", "auditoria"]
_GITHUB_USER = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$")
Estado = Literal["pending", "in_progress", "completed"]


def _https(v: str | None) -> str | None:
    v = (v or "").strip()
    if not v:
        return None
    partes = urlsplit(v)
    if (not v.startswith("https://") or partes.scheme != "https" or not partes.hostname
            or "." not in partes.hostname or len(v) > 500 or any(c.isspace() for c in v)):
        raise ValueError("Debe ser un enlace https:// con dominio, de hasta 500 caracteres")
    return v


class ModuloOut(BaseModel):
    id: int
    position: int
    title: str
    objective: str | None
    topics: str | None
    lab: str | None
    estimated_hours: int | None
    weight_percent: int | None
    resource_url: str | None = None


class PlanOut(BaseModel):
    id: int
    name: str
    slug: str
    area: str
    description: str | None
    target_certification: str | None
    vendor: str | None
    exam_code: str | None
    estimated_hours: int | None
    modules_count: int
    line: str | None = None
    provider: str = "fabricante"
    audience: str = "colaborador"
    has_repository: bool = False


class PlanDetalle(PlanOut):
    modules: list[ModuloOut]
    repository_url: str | None = None
    repository_locked: bool = False


class PlanEditar(BaseModel):
    line: Linea | None = None
    provider: Literal["fabricante", "ninjatech"] | None = None
    audience: Literal["colaborador", "cliente", "ambos"] | None = None
    repository_url: str | None = None

    @field_validator("repository_url")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        return _https(v)


class ModuloEditar(BaseModel):
    resource_url: str | None = None

    @field_validator("resource_url")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        return _https(v)


class AsignarIn(BaseModel):
    user_id: int
    target_date: date | None = None
    weekly_hours: int | None = Field(default=None, ge=1, le=80)


class PedidoIn(BaseModel):
    github_user: str = Field(min_length=1, max_length=40)
    note: str | None = Field(default=None, max_length=300)

    @field_validator("github_user")
    @classmethod
    def _usuario(cls, v: str) -> str:
        v = v.strip().removeprefix("@")
        if not _GITHUB_USER.match(v):
            raise ValueError("Usuario de GitHub no válido")
        return v


class PedidoRespuesta(BaseModel):
    status: Literal["concedido", "rechazado"]


class PedidoOut(BaseModel):
    id: int
    plan_id: int
    plan_name: str
    user_id: int
    user_name: str
    github_user: str
    note: str | None
    status: str
    created_at: datetime
    resolved_at: datetime | None


class EnrollIn(BaseModel):
    target_date: date | None = None
    weekly_hours: int | None = Field(default=None, ge=1, le=80)


class AvanceIn(BaseModel):
    # Opcional: guardar solo horas, evidencia o notas no debe reenviar un estado viejo
    # (otra pestaña pudo cambiarlo entretanto). Sin status, el estado no se toca.
    # SkipJsonSchema: el contrato publica el mismo enum, ahora opcional; un anyOf con
    # null lo leeria el control de OpenAPI como valores de enum eliminados.
    status: Estado | SkipJsonSchema[None] = None
    hours_spent: int | None = Field(default=None, ge=0, le=1000)
    evidence_url: str | None = Field(default=None, max_length=500)
    notes: str | None = Field(default=None, max_length=2000)


class AvanceModulo(ModuloOut):
    status: str
    hours_spent: int | None
    evidence_url: str | None
    notes: str | None
    progress_id: int | None
    validated: bool


class InscripcionOut(BaseModel):
    id: int
    plan_id: int
    plan_name: str
    exam_code: str | None
    target_date: date | None
    weekly_hours: int | None
    percent: int
    modules_done: int
    modules_total: int
    hours_done: int
    hours_total: int


class InscripcionDetalle(InscripcionOut):
    modules: list[AvanceModulo]


class EquipoFila(BaseModel):
    enrollment_id: int
    user_id: int
    user_name: str
    plan_name: str
    percent: int
    modules_done: int
    modules_total: int
    pending_validation: int
