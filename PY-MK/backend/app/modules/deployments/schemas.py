"""Entradas y salidas del registro de despliegues. El cliente tiene su propio esquema de salida."""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.common.texto_sin_claves import sin_secretos
from app.core.time_utils import utcnow

Resultado = Literal["ok", "fallido", "revertido"]
_VERSION = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._+\-/]{0,59}$")
_MARGEN_FUTURO = timedelta(minutes=5)


# --------------------------------------------------------------------------
# Esquemas de entrada
# --------------------------------------------------------------------------


def _version(v: str | None) -> str | None:
    if v is None:
        return None
    v = v.strip()
    if not _VERSION.match(v):
        raise ValueError("La versión es una etiqueta o un SHA corto: letras, números, '.', '-', '_', '+' o '/'.")
    return sin_secretos(v)


def _fecha(v: datetime | None) -> datetime | None:
    if v is None:
        return None
    if v.tzinfo is not None:  # se guarda en UTC sin zona, como el resto de la base
        v = v.astimezone(timezone.utc).replace(tzinfo=None)
    if v > utcnow() + _MARGEN_FUTURO:
        raise ValueError("Un despliegue no puede tener fecha futura.")
    return v


class DespliegueIn(BaseModel):
    system_id: int
    environment_id: int
    version: str = Field(min_length=1, max_length=60)
    summary: str = Field(min_length=3, max_length=500)
    deployed_at: datetime | None = None
    backup_done: bool = False
    smoke_test_passed: bool = False
    rollback_plan_written: bool = False
    rollback_plan: str | None = Field(default=None, max_length=500)
    result: Resultado = "ok"
    project_id: int | None = None

    @field_validator("version")
    @classmethod
    def _v(cls, v: str | None) -> str | None:
        return _version(v)

    @field_validator("summary", "rollback_plan")
    @classmethod
    def _t(cls, v: str | None) -> str | None:
        return sin_secretos(v)

    @field_validator("deployed_at")
    @classmethod
    def _f(cls, v: datetime | None) -> datetime | None:
        return _fecha(v)


class DespliegueUpdate(BaseModel):
    version: str | None = Field(default=None, min_length=1, max_length=60)
    summary: str | None = Field(default=None, min_length=3, max_length=500)
    deployed_at: datetime | None = None
    backup_done: bool | None = None
    smoke_test_passed: bool | None = None
    rollback_plan_written: bool | None = None
    rollback_plan: str | None = Field(default=None, max_length=500)
    result: Resultado | None = None

    @field_validator("version")
    @classmethod
    def _v(cls, v: str | None) -> str | None:
        return _version(v)

    @field_validator("summary", "rollback_plan")
    @classmethod
    def _t(cls, v: str | None) -> str | None:
        return sin_secretos(v)

    @field_validator("deployed_at")
    @classmethod
    def _f(cls, v: datetime | None) -> datetime | None:
        return _fecha(v)


# --------------------------------------------------------------------------
# Esquemas de salida
# --------------------------------------------------------------------------


class DespliegueClienteOut(BaseModel):
    id: int
    system_id: int
    system_name: str
    environment_kind: str
    version: str
    summary: str
    deployed_at: datetime
    result: str


class DespliegueEquipoOut(DespliegueClienteOut):
    environment_id: int | None
    deployed_by: int | None
    deployed_by_name: str | None
    backup_done: bool
    smoke_test_passed: bool
    rollback_plan_written: bool
    rollback_plan: str | None
    project_id: int | None
    published_update_id: int | None
    can_edit: bool
