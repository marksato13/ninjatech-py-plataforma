from datetime import datetime
from typing import Literal

from pydantic import ConfigDict, Field, field_validator

from app.common.schemas.base import ORMModel
from app.modules.services.schemas.offer import OfferDetails, Readiness, Tool

RevisionStatus = Literal["draft", "submitted", "published", "superseded"]


class ServiceContent(ORMModel):
    """Lo que se edita de un servicio. El slug y el área no cambian: hay enlaces y solicitudes que dependen de ellos."""

    offer_details: OfferDetails | None = None
    readiness: Readiness | None = None
    training_goal: str | None = Field(default=None, max_length=500)
    tools: list[Tool] = Field(default_factory=list, max_length=20)
    title: str = Field(min_length=2, max_length=120)
    category: str | None = Field(default=None, max_length=80)
    summary: str | None = Field(default=None, max_length=255)
    description: str | None = Field(default=None, max_length=1000)
    price_label: str | None = Field(default=None, max_length=80)
    is_public: bool
    active: bool


class ServiceDraftWrite(ServiceContent):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    # La versión que tenía delante quien guarda; 0 si no había borrador.
    edit_version: int = Field(ge=0)

    @field_validator("category", "summary", "description", "price_label")
    @classmethod
    def _vacio_es_nulo(cls, value: str | None) -> str | None:
        return value or None


class ServiceDraftAction(ORMModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    edit_version: int = Field(ge=1)


class ServiceDraftReturn(ServiceDraftAction):
    note: str = Field(min_length=3, max_length=500)


class ServiceRevisionRead(ServiceContent):
    id: int
    service_id: int
    revision: int
    status: RevisionStatus
    edit_version: int
    review_note: str | None = None
    edited_by_name: str | None = None
    approved_by_name: str | None = None
    approved_at: datetime | None = None
    updated_at: datetime


class ServiceRevisions(ORMModel):
    live: ServiceContent
    draft: ServiceRevisionRead | None = None
    history: list[ServiceRevisionRead]


class OpenRevision(ORMModel):
    service_id: int
    status: RevisionStatus