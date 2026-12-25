"""Entradas y salidas de Crecimiento."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, StringConstraints

Texto = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]


class NivelOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    numero: int
    nombre: str
    descripcion: str
    puntos: int
    tareas: int
    skills: int
    certificaciones: int


class RequisitoOut(BaseModel):
    code: Literal["puntos", "tareas", "skills", "certificaciones"]
    actual: int
    meta: int


class ValidacionOut(BaseModel):
    id: int
    title: str
    difficulty: int
    quality: int
    feedback: str | None
    points: int
    created_at: datetime


class CambioOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    level: int
    note: str | None
    created_at: datetime


class ProgresoOut(BaseModel):
    user_id: int
    full_name: str
    is_active: bool
    level: NivelOut
    next_level: NivelOut | None
    points: int
    tasks: int
    modules: int
    skills: int
    certifications: int
    requirements: list[RequisitoOut]
    can_promote: bool


class LogroOut(BaseModel):
    code: str
    nombre: str
    conseguido: bool


class MiProgresoOut(ProgresoOut):
    achievements: list[LogroOut]
    reviews: list[ValidacionOut]
    history: list[CambioOut]


class TareaPendienteOut(BaseModel):
    task_id: int
    title: str
    project_name: str
    user_id: int
    full_name: str


class ValidarIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    difficulty: Literal[1, 2, 3]
    quality: Literal[1, 2, 3]
    feedback: Texto | None = None


class SubirIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    note: Texto | None = None


class CorregirIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    level: Literal[1, 2, 3, 4, 5]
    note: Texto
