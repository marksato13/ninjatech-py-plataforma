"""Entradas y salidas de los casos de aceptación. El cliente tiene su propio esquema de salida."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.common.texto_sin_claves import sin_secretos




# --------------------------------------------------------------------------
# Esquemas
# --------------------------------------------------------------------------


class CasoIn(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    steps: str = Field(min_length=3, max_length=4000)
    expected: str = Field(min_length=3, max_length=2000)
    position: int | None = Field(default=None, ge=0, le=10000)

    @field_validator("title", "steps", "expected")
    @classmethod
    def _limpio(cls, v: str) -> str:
        return sin_secretos(v) or ""


class CasoUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=200)
    steps: str | None = Field(default=None, min_length=3, max_length=4000)
    expected: str | None = Field(default=None, min_length=3, max_length=2000)
    position: int | None = Field(default=None, ge=0, le=10000)

    @field_validator("title", "steps", "expected")
    @classmethod
    def _limpio(cls, v: str | None) -> str | None:
        return sin_secretos(v)


class DecisionIn(BaseModel):
    decision: Literal["aprobado", "observado"]
    note: str | None = Field(default=None, max_length=1000)

    @field_validator("note")
    @classmethod
    def _limpio(cls, v: str | None) -> str | None:
        return sin_secretos(v)


class CasoClienteOut(BaseModel):
    """Lo que ve el cliente: qué comprobar y su propia decisión. Nada de quién del equipo lo escribió."""

    id: int
    project_id: int
    position: int
    title: str
    steps: str
    expected: str
    status: str
    client_note: str | None
    decided_at: datetime | None


class RequisitosDelCasoIn(BaseModel):
    """La lista completa: sustituye a la anterior."""

    codes: list[str] = Field(max_length=200)


class CoberturaItemOut(BaseModel):
    code: str
    title: str
    kind: str
    priority: str
    case_ids: list[int]


class CoberturaOut(BaseModel):
    """Sobre la última versión aprobada; si no hay, sobre la última escrita."""

    version_number: int | None
    version_status: str | None
    uncovered: int
    items: list[CoberturaItemOut]


class CasoEquipoOut(CasoClienteOut):
    # El cliente no los recibe: puede haber códigos de un borrador que aún no ve.
    requirement_codes: list[str] = Field(default_factory=list)
    decided_by: int | None
    created_by: int | None
    created_at: datetime
    updated_at: datetime


class ResumenOut(BaseModel):
    total: int
    pendiente: int
    aprobado: int
    observado: int
    ready_for_signoff: bool


class VistaClienteOut(BaseModel):
    project_id: int
    can_manage: bool
    can_decide: bool
    summary: ResumenOut
    cases: list[CasoClienteOut]


class VistaEquipoOut(VistaClienteOut):
    cases: list[CasoEquipoOut]
