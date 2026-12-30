from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

NoticeKind = Literal["cotizacion", "orden", "ticket", "documento", "avance"]


class ClientNotice(BaseModel):
    key: str
    kind: NoticeKind
    title: str
    detail: str | None = None
    href: str
    at: datetime
    read: bool


class ClientNoticeList(BaseModel):
    items: list[ClientNotice]
    unread: int


class ClientNoticeReadIn(BaseModel):
    keys: list[str] = Field(min_length=1, max_length=50)
