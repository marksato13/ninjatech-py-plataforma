"""Entradas y salidas del levantamiento de requisitos. El cliente tiene su propio esquema de salida."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.common.texto_sin_claves import sin_secretos
from app.modules.requirements import approval

Tipo = Literal["funcional", "no_funcional", "regla", "fuera"]
Prioridad = Literal["imprescindible", "despues"]


# --------------------------------------------------------------------------
# Esquemas
# --------------------------------------------------------------------------


class RequisitosResumenIn(BaseModel):
    summary: str | None = Field(default=None, max_length=4000)

    @field_validator("summary")
    @classmethod
    def _limpio(cls, v: str | None) -> str | None:
        return sin_secretos(v)


class _Textos(BaseModel):
    @field_validator("title", "detail", "source_note", check_fields=False)
    @classmethod
    def _limpio(cls, v: str | None) -> str | None:
        return sin_secretos(v)

    @field_validator("title", check_fields=False)
    @classmethod
    def _con_texto(cls, v: str | None) -> str:
        if v is None or len(v) < 3:
            raise ValueError("Escribe al menos 3 caracteres.")
        return v


class RequisitoIn(_Textos):
    kind: Tipo
    title: str = Field(max_length=200)
    detail: str | None = Field(default=None, max_length=4000)
    priority: Prioridad = "imprescindible"
    source_note: str | None = Field(default=None, max_length=500)


class RequisitoUpdate(_Textos):
    """Sin `kind`: el código lleva su prefijo y no debe cambiar de significado."""

    title: str | None = Field(default=None, max_length=200)
    detail: str | None = Field(default=None, max_length=4000)
    priority: Prioridad | None = None
    position: int | None = Field(default=None, ge=0, le=10000)
    source_note: str | None = Field(default=None, max_length=500)


class RequisitosDecisionIn(BaseModel):
    decision: Literal["aprobado", "observado"]
    note: str | None = Field(default=None, max_length=1000)

    @field_validator("note")
    @classmethod
    def _limpio(cls, v: str | None) -> str | None:
        return sin_secretos(v)


class RequisitoClienteOut(BaseModel):
    id: int
    code: str
    kind: str
    title: str
    detail: str | None
    priority: str
    position: int


class RequisitoEquipoOut(RequisitoClienteOut):
    source_note: str | None


class RequisitosVersionClienteOut(BaseModel):
    id: int
    number: int
    status: str
    summary: str | None
    client_note: str | None
    sent_at: datetime | None
    decided_at: datetime | None
    items: list[RequisitoClienteOut]


class RequisitosVersionEquipoOut(RequisitosVersionClienteOut):
    sent_by: int | None
    decided_by: int | None
    created_by: int | None
    created_at: datetime
    items: list[RequisitoEquipoOut]


class ApprovalOut(BaseModel):
    phase: str
    representative_assigned: bool
    status: approval.ApprovalStatus


class ApprovalConfigIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    phase: str | None
    representative_id: int | None


class CandidateOut(BaseModel):
    id: int
    name: str


class PhaseOptionOut(BaseModel):
    key: str
    label: str


class ApprovalConfigOut(ApprovalConfigIn):
    candidates: list[CandidateOut]
    phases: list[PhaseOptionOut]


class RequisitosClienteOut(BaseModel):
    project_id: int
    can_write: bool
    can_send: bool
    can_decide: bool
    approved_number: int | None
    approval: ApprovalOut | None = None
    versions: list[RequisitosVersionClienteOut]


class RequisitosEquipoOut(RequisitosClienteOut):
    versions: list[RequisitosVersionEquipoOut]
