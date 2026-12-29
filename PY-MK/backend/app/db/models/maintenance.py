"""Acuerdos por sistema y mes. Cada edición conserva la versión previa."""
from datetime import datetime

from sqlalchemy import JSON, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time_utils import utcnow
from app.db.base import Base


class MaintenanceAgreement(Base):
    __tablename__ = "maintenance_agreements"
    __table_args__ = (
        UniqueConstraint("organization_id", "system_id", "month", "revision", name="uq_maintenance_month_revision"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"))
    system_id: Mapped[int] = mapped_column(ForeignKey("client_systems.id"))
    month: Mapped[str] = mapped_column(String(7))
    revision: Mapped[int]
    policy: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
