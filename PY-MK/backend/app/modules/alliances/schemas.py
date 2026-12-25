"""Entradas de Alianzas. Los importes van en moneda menor."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]


class PartnerInput(BaseModel):
    name: Name


class AssignmentInput(BaseModel):
    partner_id: int
    user_id: int


class DeliveryInput(BaseModel):
    assignment_id: int
    title: Label
    shared: bool = False


class SettlementInput(BaseModel):
    assignment_id: int
    concept: Label
    amount_minor: int = Field(gt=0, le=1_000_000_000)
    currency: Literal["PEN", "USD"]
