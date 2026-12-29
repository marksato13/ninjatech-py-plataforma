from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class SearchResult(BaseModel):
    type: Literal["client", "project", "ticket", "work_order", "quote"]
    id: int
    title: str
    subtitle: str
    href: str
    # Lo que también se busca sin mostrarse aparte: número de ticket, de orden o de cotización.
    extra: str | None = Field(default=None, exclude=True)


class SearchResponse(BaseModel):
    """Sin totales: solo lo que la persona puede abrir, como mucho unos pocos por tipo."""

    results: list[SearchResult]
