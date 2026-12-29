"""Entradas y salidas de órdenes de trabajo. El técnico no recibe montos (R-14)."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from app.common.texto_sin_claves import sin_secretos


class _Limpio(BaseModel):
    @field_validator("title", "description", "note", check_fields=False)
    @classmethod
    def _sin_claves(cls, v: str | None) -> str | None:
        return sin_secretos(v)


class WorkRequestIn(_Limpio):
    # Lo decide el servidor cuando quien pide es el cliente.
    service_id: int | None = Field(default=None, gt=0)
    service_request_id: int | None = Field(default=None, gt=0)
    client_id: int | None = None
    site_id: int | None = None
    title: str = Field(max_length=200)
    description: str | None = Field(default=None, max_length=4000)
    priority: Literal["low", "medium", "high", "critical"] = "medium"

    @field_validator("title")
    @classmethod
    def _con_texto(cls, v: str | None) -> str:
        if not v or len(v) < 3:
            raise ValueError("Escribe al menos 3 caracteres.")
        return v


class WorkRequestStatusIn(_Limpio):
    status: Literal["reviewing", "discarded"]
    note: str | None = Field(default=None, max_length=1000)


Billing = Literal["standard", "setup", "renewal", "optional"]


class CatalogPart(BaseModel):
    title: str
    quantity: int
    unit: str
    duration_months: int | None


class CatalogSnapshot(BaseModel):
    title: str
    kind: str
    revision: int | None
    summary: str | None
    valid_from: date | None
    valid_until: date | None
    components: list[CatalogPart]


class QuoteItemIn(_Limpio):
    billing: Billing = "standard"
    kind: Literal["labor", "material", "travel"]
    description: str = Field(max_length=300)
    quantity: Decimal = Field(gt=0, le=100_000, max_digits=10, decimal_places=2)
    unit_price: Decimal = Field(ge=0, le=10_000_000, max_digits=12, decimal_places=2)

    @field_validator("description")
    @classmethod
    def _con_texto(cls, v: str | None) -> str:
        if not v:
            raise ValueError("Describe el ítem.")
        return v


class QuoteIn(BaseModel):
    """Borrador completo: los montos los calcula el servidor."""

    refresh_catalog: bool = False
    items: list[QuoteItemIn] = Field(max_length=100)
    valid_until: date
    currency: Literal["PEN", "USD"] = "PEN"
    with_igv: bool = True


QuoteLimit = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]


class QuotePolicy(BaseModel):
    model_config = ConfigDict(extra="forbid")
    PEN: QuoteLimit | None
    USD: QuoteLimit | None


class QuoteReviewIn(_Limpio):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    revision: int = Field(gt=0)
    decision: Literal["request", "approve", "return"]
    note: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def _require_reason(self):
        if self.decision == "return" and not self.note:
            raise ValueError("Indica qué se debe corregir.")
        return self


class QuoteReviewOut(BaseModel):
    status: Literal["not_required", "required", "pending", "approved", "changes_requested"]
    revision: int
    limit: Decimal | None
    can_review: bool
    note: str | None


class QuoteDecisionIn(_Limpio):
    decision: Literal["approved", "rejected"]
    note: str | None = Field(default=None, max_length=1000)


class WorkOrderAssignIn(BaseModel):
    assigned_to: int
    scheduled_for: datetime | None = None


class WorkOrderStatusIn(_Limpio):
    status: Literal["in_progress", "on_hold", "completed", "accepted", "closed", "cancelled"]
    note: str | None = Field(default=None, max_length=1000)
    # Solo el equipo puede dejar una nota que el cliente no ve.
    internal: bool = False


class WorkOrderProjectsIn(BaseModel):
    """Solo los cambios: así dos personas a la vez no se borran lo que puso la otra."""

    model_config = ConfigDict(extra="forbid")

    add: list[int] = Field(default_factory=list, max_length=50)
    remove: list[int] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def _sin_contradicciones(self) -> WorkOrderProjectsIn:
        if set(self.add) & set(self.remove):
            raise ValueError("Un proyecto no se puede poner y quitar a la vez.")
        return self


class WorkOrderProjectOut(BaseModel):
    id: int
    name: str


class WorkEventOut(BaseModel):
    from_status: str | None
    to_status: str
    note: str | None
    created_at: datetime


class WorkRequestOut(BaseModel):
    service_id: int | None = None
    service_request_id: int | None = None
    id: int
    client_id: int
    site_id: int | None
    title: str
    description: str | None
    priority: str
    status: str
    line_id: int | None
    created_at: datetime


class WorkRequestDetailOut(WorkRequestOut):
    events: list[WorkEventOut]


class QuoteItemOut(BaseModel):
    billing: Billing = "standard"
    kind: str
    description: str
    quantity: Decimal
    unit_price: Decimal
    line_total: Decimal


class QuoteOut(BaseModel):
    review_pending: bool = False
    id: int
    request_id: int
    number: str
    version: int
    status: str
    currency: str
    subtotal: Decimal
    tax: Decimal
    total: Decimal
    valid_until: date
    sent_at: datetime | None
    decided_at: datetime | None
    decision_note: str | None
    work_order_id: int | None


class QuoteDetailOut(QuoteOut):
    catalog_snapshot: CatalogSnapshot | None = None
    review: QuoteReviewOut | None = None
    items: list[QuoteItemOut]
    events: list[WorkEventOut]


class WorkOrderItemOut(BaseModel):
    """Lo que hay que hacer, sin precios."""

    kind: str
    description: str
    quantity: Decimal


class WorkOrderOut(BaseModel):
    id: int
    number: str
    status: str
    client_id: int
    client_name: str
    site_name: str | None
    site_address: str | None
    title: str
    scheduled_for: datetime | None
    started_at: datetime | None
    completed_at: datetime | None
    accepted_at: datetime | None
    closed_at: datetime | None
    completion_note: str | None


class WorkOrderTeamOut(WorkOrderOut):
    external_number: str | None = None
    line_id: int | None
    assigned_to: int | None
    assignee_name: str | None
    contact_name: str | None
    contact_phone: str | None


class WorkOrderRatingIn(BaseModel):
    """D-44: nota de 1 a 5 y, si quiere, un comentario."""

    score: int = Field(ge=1, le=5)
    comment: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None


class WorkOrderRatingOut(BaseModel):
    score: int
    comment: str | None
    created_at: datetime


class WorkOrderRatingSummaryItem(WorkOrderRatingOut):
    work_order_id: int
    work_order_number: str
    client_name: str


class WorkOrderRatingSummary(BaseModel):
    """Sin valoraciones, `average` es null: no se inventa un promedio."""

    count: int
    average: float | None
    recent: list[WorkOrderRatingSummaryItem]


class WorkOrderDetailOut(WorkOrderOut):
    items: list[WorkOrderItemOut]
    events: list[WorkEventOut]
    rating: WorkOrderRatingOut | None = None


class WorkOrderTeamDetailOut(WorkOrderTeamOut):
    delivery_service_id: int | None = None
    items: list[WorkOrderItemOut]
    events: list[WorkEventOut]
    rating: WorkOrderRatingOut | None = None


class OrderImportRow(BaseModel):
    row: int
    number: str
    quote: str
    tax_id: str
    currency: str
    amount: Decimal | None
    status: Literal["invalid", "duplicate", "conflict", "ready", "imported"]
    reason: str


class OrderImportReport(BaseModel):
    digest: str
    rows: list[OrderImportRow]
    ready: int
    imported: int
