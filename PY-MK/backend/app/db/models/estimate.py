"""El costo interno se guarda separado de los importes que ve el cliente."""
from datetime import datetime
from decimal import Decimal

from sqlalchemy import JSON, Boolean, ForeignKey, Numeric, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time_utils import utcnow
from app.db.base import Base


class ProjectScope:
    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"))
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"))


class Estimate(ProjectScope, Base):
    __tablename__ = "estimates"
    __table_args__ = (UniqueConstraint("project_id", "version"),)

    version: Mapped[int]
    revision: Mapped[int]
    status: Mapped[str] = mapped_column(String(16))
    currency: Mapped[str] = mapped_column(String(3))
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    reviewed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    reviewed_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class EstimateItem(Base):
    __tablename__ = "estimate_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"))
    estimate_id: Mapped[int] = mapped_column(ForeignKey("estimates.id"), index=True)
    kind: Mapped[str] = mapped_column(String(12))
    role: Mapped[str] = mapped_column(String(100))
    hours: Mapped[Decimal] = mapped_column(Numeric(8, 2))
    unit_cost: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    risk_percent: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    recurring: Mapped[bool] = mapped_column(Boolean)


class RateCard(ProjectScope, Base):
    """La selección previa solo se reutiliza en el mismo proyecto y moneda."""
    __tablename__ = "rate_cards"
    __table_args__ = (UniqueConstraint("project_id", "currency", "role"),)

    currency: Mapped[str] = mapped_column(String(3))
    role: Mapped[str] = mapped_column(String(100))
    unit_cost: Mapped[Decimal] = mapped_column(Numeric(12, 2))


class HourSuggestion(ProjectScope, Base):
    __tablename__ = "estimate_hours"
    __table_args__ = (UniqueConstraint("project_id", "user_id", "role"),)

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    role: Mapped[str] = mapped_column(String(100))
    hours: Mapped[Decimal] = mapped_column(Numeric(8, 2))


class MilestoneBatch(ProjectScope, Base):
    """Una sola confirmación por proyecto aunque se reintente o cambie la versión."""
    __tablename__ = "estimate_batches"
    __table_args__ = (UniqueConstraint("project_id"),)

    estimate_id: Mapped[int] = mapped_column(ForeignKey("estimates.id"))
    milestone_ids: Mapped[list[int]] = mapped_column(JSON)
    confirmed_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    confirmed_at: Mapped[datetime] = mapped_column(default=utcnow)
