"""Datos del plan de un proyecto: borrador, pasos, avance y siguiente acción."""

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from app.core import fases


def _texto(minimo: int, maximo: int):
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=minimo, max_length=maximo)]


class PasoIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # El paso del borrador que se conserva; vacío, uno nuevo.
    id: int | None = None
    title: _texto(3, 200)
    phase: str
    required: bool = True
    closure_rule: _texto(5, 300)
    evidence: _texto(0, 300) | None = None

    @field_validator("phase")
    @classmethod
    def _fase(cls, v: str) -> str:
        if not fases.es_valida(v):
            raise ValueError("Fase desconocida")
        return v


class BorradorIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    edit_version: int
    formality_level: Literal["basica", "media", "alta"]
    steps: list[PasoIn] = Field(max_length=80)

    @model_validator(mode="after")
    def _pasos(self):
        ids = [p.id for p in self.steps if p.id is not None]
        if len(set(ids)) != len(ids):
            raise ValueError("Hay un paso repetido")
        orden = [fases.indice(p.phase) for p in self.steps]
        if orden != sorted(orden):
            raise ValueError("Los pasos deben seguir el orden de las fases")
        return self


class AprobarIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    edit_version: int


class AbrirIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    template_version_id: int | None = None


class AsignarIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    owner_user_id: int | None = None
    due_at: date | None = None


class EstadoIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["pending", "in_progress", "blocked", "done", "skipped"]
    # Por qué se bloquea, se omite o se reabre.
    reason: _texto(3, 500) | None = None
    note: _texto(3, 500) | None = None
    evidence_doc_id: int | None = None


class PasoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    position: int
    title: str
    phase: str
    required: bool
    closure_rule: str
    evidence: str | None
    owner_user_id: int | None
    owner_name: str | None = None
    due_at: date | None
    status: str
    blocked_reason: str | None
    approval_blocked: bool = False
    exception_reason: str | None
    note: str | None
    evidence_doc_id: int | None
    evidence_title: str | None = None
    evidence_ref: str | None
    closed_at: datetime | None


class PlanOut(BaseModel):
    # Formación tiene otro PlanOut y FastAPI los distingue por módulo. Este valor fija el nombre
    # publicado en el contrato: cambiarlo rompe a quien lo consume.
    __module__ = "app.modules.projects.routers.plan"

    id: int
    revision: int
    formality_level: str
    edit_version: int
    status: str
    template_version_id: int | None
    approved_at: datetime | None
    steps: list[PasoOut]


class AccionOut(BaseModel):
    step_id: int
    title: str
    phase: str
    status: str
    owner_name: str | None
    due_at: date | None
    overdue: bool
    blocked_reason: str | None
    closure_rule: str
    # Qué falta para poder avanzar: responsable, fecha o evidencia.
    missing: list[Literal["owner", "due", "evidence"]]


class VistaOut(BaseModel):
    can_manage: bool
    phase: str
    approved: PlanOut | None
    draft: PlanOut | None
    next_action: AccionOut | None
    # Pasos obligatorios del plan aprobado.
    required_total: int
    required_closed: int
