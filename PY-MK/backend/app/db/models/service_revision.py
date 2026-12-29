from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time_utils import utcnow
from app.db.base import Base

_ABIERTA = text("status IN ('draft', 'submitted')")
_PUBLICADA = text("status = 'published'")


class ServiceRevision(Base):
    """Una versión del contenido de un servicio. La web lee `services`, que solo cambia al publicar."""

    __tablename__ = "service_revisions"
    __table_args__ = (
        CheckConstraint("status IN ('draft', 'submitted', 'published', 'superseded')", name="status"),
        UniqueConstraint("service_id", "revision", name="uq_service_revisions_revision"),
        Index("uq_service_revisions_open", "service_id", unique=True,
              postgresql_where=_ABIERTA, sqlite_where=_ABIERTA),
        Index("uq_service_revisions_published", "service_id", unique=True,
              postgresql_where=_PUBLICADA, sqlite_where=_PUBLICADA),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), nullable=False, index=True)
    service_id: Mapped[int] = mapped_column(ForeignKey("services.id", ondelete="CASCADE"), nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(12), nullable=False, default="draft")
    # Sube con cada cambio: quien guarda o aprueba una copia vieja recibe 409.
    edit_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    title: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[str | None] = mapped_column(String(80), nullable=True)
    summary: Mapped[str | None] = mapped_column(String(255), nullable=True)
    description: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    price_label: Mapped[str | None] = mapped_column(String(80), nullable=True)
    is_public: Mapped[bool] = mapped_column(Boolean, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False)

    offer_details: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    # Motivo de quien la devolvió sin publicar.
    review_note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    edited_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)