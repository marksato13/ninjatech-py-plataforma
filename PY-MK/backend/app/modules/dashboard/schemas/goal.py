"""Metas personales."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Goal(BaseModel):
    model_config = ConfigDict(extra="forbid")

    metric: Literal["direction", "operations", "sales", "dev", "sec", "work", "client", "partner"]
    scope: Literal["todo", "dev", "sec"]
    target: int | None = Field(strict=True, ge=0, le=999999)
