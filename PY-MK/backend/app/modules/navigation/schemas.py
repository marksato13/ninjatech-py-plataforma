"""Menús editables por rol."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

Superficie = Literal["public", "staff", "portal"]


class Cambio(BaseModel):
    superficie: Superficie
    clave: str = Field(min_length=1, max_length=120)
    audiencia: str = Field(min_length=1, max_length=20)
    visible: bool


class CambiosIn(BaseModel):
    cambios: list[Cambio] = Field(min_length=1, max_length=200)
