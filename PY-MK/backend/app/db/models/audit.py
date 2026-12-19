from datetime import date, datetime

from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.time_utils import utcnow
from app.db.base import Base


class Audit(Base):
    """26-P1: encargo de auditoría formal (COBIT 2019 / ISO 19011).

    No confundir con AuditLog (modules/audit) -- aquel es el log técnico
    de eventos; esto es la gestión de auditorías como servicio
    profesional. El log es insumo probatorio de estas auditorías.
    """

    __tablename__ = "audits"
    __table_args__ = (
        UniqueConstraint("organization_id", "code", name="uq_audits_organization_code"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[int] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    client_id: Mapped[int] = mapped_column(
        ForeignKey("clients.id", ondelete="CASCADE"), nullable=False
    )
    code: Mapped[str] = mapped_column(String(30), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    objective: Mapped[str | None] = mapped_column(Text, nullable=True)
    scope: Mapped[str | None] = mapped_column(Text, nullable=True)
    framework: Mapped[str] = mapped_column(String(20), nullable=False)
    audit_type: Mapped[str] = mapped_column(String(20), nullable=False)
    lead_auditor_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    planned_start: Mapped[date | None] = mapped_column(Date, nullable=True)
    planned_end: Mapped[date | None] = mapped_column(Date, nullable=True)
    actual_end: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="planned")
    opinion: Mapped[str | None] = mapped_column(String(30), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow
    )

    client = relationship("Client")
    lead_auditor = relationship("User", foreign_keys=[lead_auditor_id])


class AuditProgramItem(Base):
    """26-P2: una prueba del programa de trabajo, sobre un objetivo COBIT 2019.

    El resultado empieza en `not_tested`; `tested_at` se fija al registrarlo.
    La madurez (0-5) es la del objetivo según la prueba.
    """

    __tablename__ = "audit_program_items"
    __table_args__ = (
        CheckConstraint("maturity_level IS NULL OR (maturity_level >= 0 AND maturity_level <= 5)",
                        name="ck_audit_program_maturity"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    audit_id: Mapped[int] = mapped_column(ForeignKey("audits.id", ondelete="CASCADE"), nullable=False, index=True)
    objective_code: Mapped[str] = mapped_column(String(10), nullable=False)
    procedure: Mapped[str] = mapped_column(Text, nullable=False)
    assigned_to: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    result: Mapped[str] = mapped_column(String(30), nullable=False, default="not_tested", server_default="not_tested")
    maturity_level: Mapped[int | None] = mapped_column(Integer, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    tested_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
