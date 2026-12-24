from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time_utils import utcnow
from app.db.base import Base


class SecurityEvent(Base):
    """Un evento de una consola, con el mismo formato venga de donde venga.

    El original no se copia aquí: está en la muestra (`snapshot_id`).
    """

    __tablename__ = "security_events"
    __table_args__ = (
        CheckConstraint("severity IN ('critical', 'high', 'medium', 'low', 'info')", name="severity"),
        Index("ix_security_events_org_occurred", "organization_id", "occurred_at"),
        Index("ix_security_events_client", "client_id"),
        Index("ix_security_events_integration", "integration_id"),
        Index("ix_security_events_device", "device_id"),
        Index("ix_security_events_snapshot", "snapshot_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), nullable=False)
    client_id: Mapped[int | None] = mapped_column(ForeignKey("clients.id"), nullable=True)
    integration_id: Mapped[int] = mapped_column(ForeignKey("integrations.id"), nullable=False)
    snapshot_id: Mapped[int] = mapped_column(ForeignKey("collection_snapshots.id"), nullable=False)
    device_id: Mapped[int | None] = mapped_column(ForeignKey("devices.id", ondelete="SET NULL"), nullable=True)
    source_tool: Mapped[str] = mapped_column(String(80), nullable=False)
    category: Mapped[str] = mapped_column(String(60), nullable=False)
    severity: Mapped[str] = mapped_column(String(10), nullable=False)
    source_ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    rule_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    rule_name: Mapped[str] = mapped_column(String(255), nullable=False)
    # Lo que la consola envía y no encaja en las columnas, en JSON.
    extra: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_simulated: Mapped[bool] = mapped_column(Boolean, nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    ingested_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
