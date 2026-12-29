"""Expediente documental del proyecto. La API solo acepta referencias internas."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.common.texto_sin_claves import sin_secretos


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Evidence(Input):
    code: str = Field(min_length=1, max_length=40, pattern=r"^[a-z0-9_-]+$")
    label: str | None = Field(default=None, min_length=3, max_length=100)
    document_id: int | None = Field(default=None, gt=0)
    version: int | None = Field(default=None, gt=0)
    exception: str | None = Field(default=None, min_length=12, max_length=500)

    @field_validator("exception", "label")
    @classmethod
    def clean(cls, value: str | None) -> str | None:
        return sin_secretos(value)

    @model_validator(mode="after")
    def consistent(self) -> Evidence:
        if bool(self.document_id) != bool(self.version) or (self.exception and self.document_id):
            raise ValueError("Elige un documento y su versión, o justifica una excepción.")
        return self


class Content(Input):
    profile: Literal["web", "managed", "cloud", "ot"]
    artifact: str = Field(min_length=1, max_length=60)
    # Hasta 100 partidas de 300 caracteres, más cantidades, separadores y saltos de línea.
    scope: str = Field(min_length=5, max_length=32_000)
    support: bool = False
    window_id: int | None = Field(default=None, gt=0)
    deployment_id: int | None = Field(default=None, gt=0)
    evidence: list[Evidence] = Field(default_factory=list, max_length=32)

    @field_validator("scope", "artifact")
    @classmethod
    def clean(cls, value: str) -> str:
        return sin_secretos(value)


class Save(Input):
    revision: int = Field(ge=0)
    was_approved: bool
    content: Content


class Approve(Input):
    revision: int = Field(gt=0)


class Requirement(BaseModel):
    code: str
    label: str
    guidance: str
    responsible: str
    mandatory: bool = False


class Document(BaseModel):
    id: int
    version: int
    title: str
    owner: int | None = None
    reviewer: int | None
    verified_at: datetime | None
    client_approved_at: datetime | None = None


class Option(BaseModel):
    id: int
    title: str


class Revision(BaseModel):
    revision: int
    created_by: int
    created_at: datetime
    approved_by: int | None
    approved_at: datetime | None
    content: Content
    plan_revision: int | None
    documents: list[Document]


class Delivery(BaseModel):
    project: str
    quote: str
    quote_version: int
    service: str
    scope: str
    plan_revision: int | None
    profiles: dict[str, list[Requirement]]
    sla: Requirement
    documents: list[Document]
    windows: list[Option] | None
    deployments: list[Option] | None
    history: list[Revision]
    issues: list[str]
    can_edit: bool
    can_approve: bool
    stale: bool
