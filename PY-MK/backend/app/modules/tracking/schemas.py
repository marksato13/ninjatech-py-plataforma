"""Entradas y salidas del seguimiento de proyectos."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, HttpUrl

from app.modules.projects import etapas

Clase = Literal["update", "milestone"]


class FaseOut(BaseModel):
    key: str
    label: str
    description: str
    state: Literal["done", "current", "todo"]
    tasks_total: int
    tasks_done: int
    percent: int
    source: etapas.Origen
    weight: int


class EtapaOut(BaseModel):
    """Una etapa tal como la configura un admin: todas, aunque no apliquen."""

    key: str
    label: str
    description: str | None
    default_label: str
    default_description: str
    enabled: bool
    weight: int
    percent: int | None
    repo_percent: int | None
    repo_synced_at: datetime | None


class EtapaIn(BaseModel):
    key: str
    label: str = Field(min_length=2, max_length=60)
    description: str | None = Field(default=None, max_length=200)
    enabled: bool = True
    weight: int = Field(default=1, ge=0, le=10)
    # None = que lo calcule el sistema (o lo lea del repositorio).
    percent: int | None = Field(default=None, ge=0, le=100)


class NextTaskOut(BaseModel):
    task_id: int
    title: str


class AhoraOut(NextTaskOut):
    person: str
    phase: str | None


class PersonaOut(BaseModel):
    name: str
    role: str | None
    open_tasks: int
    done_tasks: int
    working_now: bool


class EquipoOut(BaseModel):
    id: int
    hostname: str
    type: str | None
    vendor: str | None
    model: str | None
    status: str


class AvanceOut(BaseModel):
    id: int
    kind: str
    phase: str | None
    title: str
    body: str | None
    link_url: str | None
    author: str | None
    created_at: datetime
    visible_to_client: bool


class CandidatoOut(EquipoOut):
    linked: bool


class VistaOut(BaseModel):
    id: int
    name: str
    description: str | None
    line: Literal["dev", "infra"]
    status: str
    phase: str
    paused: bool
    start_date: str | None
    end_date: str | None
    progress_percent: int
    tasks_total: int
    tasks_done: int
    phases: list[FaseOut]
    now: list[AhoraOut]
    next_up: list[str]
    next_tasks: list[NextTaskOut] = Field(default_factory=list)
    team: list[PersonaOut]
    devices: list[EquipoOut]
    updates: list[AvanceOut]
    last_activity_at: datetime | None
    # Solo para el equipo:
    can_manage: bool
    has_client: bool
    can_manage_team: bool
    has_github_repository: bool
    candidate_devices: list[CandidatoOut] | None = None


class FaseIn(BaseModel):
    phase: str
    note: str | None = Field(default=None, max_length=1000)


class AvanceIn(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    body: str | None = Field(default=None, max_length=4000)
    kind: Clase = "update"
    link_url: HttpUrl | None = None
    visible_to_client: bool = True


class EquiposIn(BaseModel):
    device_ids: list[int] = Field(max_length=100)


class TareaFaseIn(BaseModel):
    phase: str | None


class RepoSyncOut(BaseModel):
    name: str
    status: Literal["ok", "sin_app", "error"]
    milestones: int
    manifest: bool


class GitHubPhaseOut(BaseModel):
    closed: int
    total: int
    percent: int


class GitHubProgressOut(BaseModel):
    github_phases: dict[str, GitHubPhaseOut]
    repositories: list[RepoSyncOut]


class SyncOut(GitHubProgressOut):
    phases: list[EtapaOut]
