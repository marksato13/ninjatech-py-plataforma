"""Datos de los equipos guardados y de su alta en un proyecto."""

from __future__ import annotations

from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, PositiveInt, StringConstraints


UserIDs = Annotated[list[PositiveInt], Field(min_length=1, max_length=100)]


class TeamCreate(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    user_ids: UserIDs


class TeamSummary(BaseModel):
    id: int
    name: str


class TeamSelection(BaseModel):
    team_id: PositiveInt


class TeamMemberPreview(BaseModel):
    user_id: int
    name: str
    status: Literal["eligible", "present", "unavailable"]


class TeamPreview(BaseModel):
    preview_token: str
    members: list[TeamMemberPreview]
    historical_conflict: bool


class TeamConfirm(TeamSelection):
    user_ids: UserIDs
    preview_token: Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
    request_id: UUID


class TeamResult(BaseModel):
    added_user_ids: list[int]
