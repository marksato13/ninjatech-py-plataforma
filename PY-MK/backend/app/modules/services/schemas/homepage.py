"""Servicios destacados en la portada."""

from pydantic import BaseModel, ConfigDict, Field


class Selection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    service_ids: list[int] = Field(max_length=50)
    expected_service_ids: list[int] = Field(max_length=50)


class PublicHighlight(BaseModel):
    slug: str
    title: str
    summary: str | None
    media: dict[str, str]


class ManagedHighlight(PublicHighlight):
    id: int
    active: bool
    is_public: bool
    position: int | None
