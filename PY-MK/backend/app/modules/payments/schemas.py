"""Entradas y salidas de los hitos de pago."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

Estado = Literal["pending", "invoiced", "paid"]
Moneda = Literal["PEN", "USD"]


# --------------------------------------------------------------------------
# Esquemas
# --------------------------------------------------------------------------


class HitoIn(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    currency: Moneda = "PEN"
    due_date: date | None = None
    status: Estado = "pending"
    note: str | None = Field(default=None, max_length=500)


class HitoUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=160)
    amount: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    currency: Moneda | None = None
    due_date: date | None = None
    status: Estado | None = None
    note: str | None = Field(default=None, max_length=500)


class HitoOut(BaseModel):
    id: int
    project_id: int
    title: str
    amount: Decimal
    currency: str
    due_date: date | None
    status: str
    overdue: bool
    note: str | None
    paid_at: datetime | None


class TotalOut(BaseModel):
    currency: str
    total: Decimal
    paid: Decimal
    pending: Decimal


class HitoClienteOut(HitoOut):
    project_name: str


class PagosClienteOut(BaseModel):
    """Los pagos de todos los proyectos de un cliente, para su ficha."""

    client_id: int
    milestones: list[HitoClienteOut]
    totals: list[TotalOut]


class CobroOut(HitoOut):
    project_name: str
    client_id: int | None
    client_name: str | None
    line_id: int | None


class CobrosOut(BaseModel):
    """Los pagos de todos los proyectos. Sin totales: la pantalla los suma según lo que filtra."""

    milestones: list[CobroOut]


class HitosOut(BaseModel):
    project_id: int
    can_manage: bool
    milestones: list[HitoOut]
    totals: list[TotalOut]
