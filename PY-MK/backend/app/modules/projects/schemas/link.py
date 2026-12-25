"""Datos de las relaciones entre proyectos."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, StringConstraints


Tipo = Literal["migration", "depends_on", "continues", "part_of", "maintains", "related"]


class RelacionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    to_project_id: int
    kind: Tipo
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)] | None = None


class RelacionOut(BaseModel):
    id: int
    kind: Tipo
    label: str
    outgoing: bool
    project_id: int
    project_name: str
    project_status: str
    note: str | None
