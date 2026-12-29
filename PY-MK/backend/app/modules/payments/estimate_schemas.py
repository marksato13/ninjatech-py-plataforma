"""Entradas de costo y respuestas distintas para el equipo y la administración."""
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.common.texto_sin_claves import sin_secretos
from app.modules.payments.schemas import Moneda

Money = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]
Percent = Annotated[Decimal, Field(ge=0, le=100, decimal_places=2)]
State = Literal["draft", "submitted", "approved", "rejected"]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, from_attributes=True)


class Hours(Input):
    role: str = Field(min_length=2, max_length=100)
    hours: Decimal = Field(gt=0, max_digits=8, decimal_places=2)

    @field_validator("role")
    @classmethod
    def clean(cls, value: str) -> str:
        return sin_secretos(" ".join(value.split()))


class Suggestion(Hours):
    user_id: int


class Line(Hours):
    kind: Literal["labor", "infra", "license", "support"]
    unit_cost: Money
    risk_percent: Percent = Decimal(0)
    recurring: bool = False

    def cost(self) -> Decimal:
        return (self.unit_cost * self.hours * (1 + self.risk_percent / 100)).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP)


class Draft(Input):
    revision: int = Field(ge=0)
    currency: Moneda
    items: list[Line] = Field(min_length=1, max_length=50)

    @model_validator(mode="after")
    def validate_lines(self):
        rates = {}
        for item in self.items:
            if item.cost() <= 0:
                raise ValueError("Cada concepto debe sumar al menos un céntimo.")
            if item.kind == "labor" and rates.setdefault(item.role.casefold(), item.unit_cost) != item.unit_cost:
                raise ValueError("Usa una tarifa por rol dentro de la versión.")
        if sum(item.cost() for item in self.items) > Decimal("9999999999.99"):
            raise ValueError("Reduce el importe de la estimación.")
        return self


class Change(Input):
    revision: int = Field(gt=0)
    action: Literal["submit", "approve", "reject"]


class Installment(Input):
    title: str = Field(min_length=3, max_length=120)
    percent: Percent = Field(gt=0)
    due_date: date | None = None

    @field_validator("title")
    @classmethod
    def clean(cls, value: str) -> str:
        return sin_secretos(value)


class Proposal(Input):
    revision: int = Field(gt=0)
    amount: Money
    installments: list[Installment] = Field(min_length=1, max_length=12)
    confirm: Literal[True]

    @field_validator("confirm", mode="before")
    @classmethod
    def explicit_confirmation(cls, value):
        if value is not True:
            raise ValueError("Confirma la publicación de los hitos.")
        return value

    @model_validator(mode="after")
    def validate_split(self):
        if sum(row.percent for row in self.installments) != 100:
            raise ValueError("Los porcentajes deben sumar 100.")
        if any(value <= 0 for value in self.amounts()):
            raise ValueError("Cada hito debe recibir al menos un céntimo.")
        return self

    def amounts(self) -> list[Decimal]:
        values = [(self.amount * row.percent / 100).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                  for row in self.installments[:-1]]
        return [*values, self.amount - sum(values)]


class Rate(BaseModel):
    role: str
    currency: Moneda
    unit_cost: Decimal


class Version(BaseModel):
    version: int
    revision: int
    status: State
    currency: Moneda
    items: list[Line]
    one_time: Decimal
    monthly: Decimal
    created_by: int
    reviewed_by: int | None
    reviewed_at: datetime | None


class Overview(BaseModel):
    versions: list[Version]
    rates: list[Rate]
    proposals: list[Suggestion]
    has_milestones: bool
    can_publish: bool
