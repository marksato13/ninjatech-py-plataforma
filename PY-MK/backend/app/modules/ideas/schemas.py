"""Entradas y salidas de Ideas."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, StringConstraints, field_validator, model_validator

from app.modules.projects.github_sync import repo_de

Titulo = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=160)]


def _texto(maximo: int):
    return Annotated[str, StringConstraints(strip_whitespace=True, max_length=maximo)]


class IdeaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Titulo
    problem: _texto(1000) | None = None
    stack: _texto(500) | None = None
    prompt: _texto(4000) | None = None
    status: Literal["new", "evaluating", "ready", "discarded"] = "new"
    line_id: int | None = None
    service_id: int | None = None


class IdeaUpdate(IdeaIn):
    """Solo cambia lo que se envía: dos pantallas abiertas no se pisan los campos."""

    title: Titulo | None = None
    status: Literal["new", "evaluating", "ready", "discarded"] | None = None

    @model_validator(mode="after")
    def _no_vacios(self):
        if any(c in self.model_fields_set and getattr(self, c) is None for c in ("title", "status")):
            raise ValueError("El nombre y el estado no pueden quedar vacíos")
        return self


class ConvertirIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_type_id: int
    # Hace falta si la idea no tiene servicio.
    service_id: int | None = None
    # Manda sobre la del servicio, como en el alta de proyectos.
    area_id: int | None = None
    client_id: int | None = None
    name: Titulo | None = None
    admin_summary: _texto(240) | None = None
    repository_url: _texto(500) | None = None

    @field_validator("repository_url")
    @classmethod
    def github_url(cls, value: str | None) -> str | None:
        if not value:
            return None
        parsed = repo_de(value)
        if not parsed or parsed[1] in (".", ".."):
            raise ValueError("Usa la dirección https://github.com/propietario/repositorio")
        return f"https://github.com/{parsed[0]}/{parsed[1]}"


class IdeaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    problem: str | None
    stack: str | None
    prompt: str | None
    status: str
    line_id: int | None
    service_id: int | None
    project_id: int | None
    created_at: datetime
    updated_at: datetime
