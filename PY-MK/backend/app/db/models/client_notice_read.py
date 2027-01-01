from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time_utils import utcnow
from app.db.base import Base


class ClientNoticeRead(Base):
    """Qué avisos del portal ya marcó como leídos cada persona del cliente (D-45).

    Los avisos no se guardan: se calculan de lo que ya existe (cotizaciones, órdenes,
    tickets, documentos y avances). Aquí solo queda la clave de cada uno que la
    persona dio por leído, por ejemplo ``orden:42``. Una por persona y clave.
    """

    __tablename__ = "client_notice_reads"
    __table_args__ = (
        UniqueConstraint("user_id", "notice_key", name="uq_client_notice_reads_user_key"),
        Index("ix_client_notice_reads_org", "organization_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    notice_key: Mapped[str] = mapped_column(String(80), nullable=False)
    read_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
