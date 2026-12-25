"""Tareas leídas de GitHub: las propias y las del equipo."""

from __future__ import annotations

from pydantic import BaseModel


class GitHubAssignment(BaseModel):
    repository_id: int
    project_id: int
    project_name: str
    number: int
    title: str
    status: str
    url: str
    milestone: str | None
    branch: str | None
    # Cuantas subtareas tiene y cuantas estan hechas; 0 de 0 significa que no
    # es una tarea con subtareas, no que las tenga todas sin hacer.
    subtasks_done: int = 0
    subtasks_total: int = 0
    # De que tarea cuelga, si cuelga de alguna. Puede venir aunque el padre no
    # este asignado a quien consulta: entonces es contexto, no navegacion.
    parent_number: int | None = None
    parent_title: str | None = None


class GitHubAssignments(BaseModel):
    issues: list[GitHubAssignment]
    unavailable_repositories: int


class TeamAssignment(GitHubAssignment):
    assignees: list[str]


class TeamAssignments(BaseModel):
    issues: list[TeamAssignment]
    unavailable_repositories: int
