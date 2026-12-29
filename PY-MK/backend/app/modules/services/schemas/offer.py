"""Composición de ofertas y referencias GitHub para el editor interno."""

from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

OfferType = Literal["service", "solution", "product", "package"]


Readiness = Literal["available", "training", "pilot", "paused"]
Tool = Annotated[str, Field(min_length=1, max_length=80, pattern=r".*\S.*")]


class OfferComponent(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    service_id: int = Field(gt=0)
    service_title: str | None = Field(default=None, max_length=120)
    quantity: int = Field(gt=0, le=100000)
    unit: str = Field(min_length=1, max_length=32)
    duration_months: int | None = Field(default=None, gt=0, le=120)


class PrivateRepository(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    label: str = Field(min_length=1, max_length=80)
    url: str = Field(
        max_length=230,
        pattern=r"^https://github\.com/[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_.-]{1,100}/?$",
    )


class OfferDetails(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: OfferType = "service"
    readiness: Readiness | None = None
    training_goal: str | None = Field(default=None, max_length=500)
    tools: list[Tool] = Field(default_factory=list, max_length=20)
    valid_from: date | None = None
    valid_until: date | None = None
    components: list[OfferComponent] = Field(default_factory=list, max_length=50)
    private_repositories: list[PrivateRepository] | None = Field(default=None, max_length=20)

    @model_validator(mode="after")
    def validate_offer(self):
        if self.readiness == "training" and not (self.training_goal or "").strip():
            raise ValueError("Indica qué debe demostrar el equipo para completar la formación")
        if self.valid_from and self.valid_until and self.valid_until < self.valid_from:
            raise ValueError("El fin de vigencia debe ser igual o posterior al inicio")
        if self.components and self.kind != "package":
            raise ValueError("Solo un paquete puede tener servicios vinculados")
        ids = [item.service_id for item in self.components]
        if len(ids) != len(set(ids)):
            raise ValueError("Un servicio solo puede aparecer una vez en el paquete")
        urls = [r.url.casefold().rstrip("/") for r in self.private_repositories or []]
        if len(urls) != len(set(urls)):
            raise ValueError("Un repositorio solo puede aparecer una vez")
        return self
