"""Entradas y salidas de las plantillas de flujo."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from app.core import fases

Codigo = Annotated[str, StringConstraints(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$", min_length=2, max_length=40)]


def _texto(minimo: int, maximo: int):
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=minimo, max_length=maximo)]


class PasoIn(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)

    code: Codigo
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


class PlantillaDatos(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: _texto(3, 160)
    summary: _texto(0, 300) | None = None
    formality: Literal["basica", "media", "alta"]
    service_id: int | None = None
    steps: list[PasoIn] = Field(max_length=60)

    @model_validator(mode="after")
    def _pasos(self):
        if len({p.code for p in self.steps}) != len(self.steps):
            raise ValueError("Hay dos pasos con el mismo código")
        orden = [fases.indice(p.phase) for p in self.steps]
        if orden != sorted(orden):
            raise ValueError("Los pasos deben seguir el orden de las fases")
        return self


class PlantillaIn(PlantillaDatos):
    code: Codigo


class PasoOut(PasoIn):
    model_config = ConfigDict(extra="ignore", from_attributes=True)

    id: int
    position: int


class PlantillaOut(BaseModel):
    id: int
    code: str
    version: int
    name: str
    summary: str | None
    formality: str
    status: str
    service_id: int | None
    updated_at: datetime
    steps: list[PasoOut]


class CarpetaOut(BaseModel):
    path: str
    purpose: str
    phase: str
    roles: list[str]
    required: bool
    example: str | None


class StackOut(BaseModel):
    code: str
    version: int
    name: str
    family: str
    summary: str
    stack: list[str]
    when_to_use: str
    folders: list[CarpetaOut]
