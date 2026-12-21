from datetime import date, datetime, timedelta

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Integer, String, Table, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.time_utils import utcnow
from app.db.base import Base

risk_threats = Table(
    "risk_threats",
    Base.metadata,
    Column("risk_id", ForeignKey("risks.id", ondelete="CASCADE"), primary_key=True),
    Column("threat_id", ForeignKey("threats.id", ondelete="RESTRICT"), primary_key=True),
)
risk_vulnerabilities = Table(
    "risk_vulnerabilities",
    Base.metadata,
    Column("risk_id", ForeignKey("risks.id", ondelete="CASCADE"), primary_key=True),
    Column("vulnerability_id", ForeignKey("vulnerabilities.id", ondelete="RESTRICT"), primary_key=True),
)


class Threat(Base):
    """25-P2: catálogo reutilizable (ISO 27005/MAGERIT). ``organization_id``
    nulo = entrada global visible por todas las organizaciones, siguiendo el
    mismo patrón que ``Skill``/``DocType``."""

    __tablename__ = "threats"
    __table_args__ = (UniqueConstraint("organization_id", "code", name="uq_threat_org_code"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[int | None] = mapped_column(ForeignKey("organizations.id"), nullable=True)
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    category: Mapped[str] = mapped_column(String(50), nullable=False)
    is_global: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class Vulnerability(Base):
    __tablename__ = "vulnerabilities"
    __table_args__ = (UniqueConstraint("organization_id", "code", name="uq_vulnerability_org_code"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[int | None] = mapped_column(ForeignKey("organizations.id"), nullable=True)
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    category: Mapped[str] = mapped_column(String(50), nullable=False)
    is_global: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class RiskAsset(Base):
    __tablename__ = "risk_assets"

    id: Mapped[int] = mapped_column(primary_key=True)
    client_id: Mapped[int] = mapped_column(ForeignKey("clients.id", ondelete="CASCADE"), nullable=False)
    device_id: Mapped[int | None] = mapped_column(ForeignKey("devices.id", ondelete="SET NULL"), nullable=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    asset_type: Mapped[str] = mapped_column(String(30), nullable=False)
    confidentiality: Mapped[int] = mapped_column(Integer, nullable=False)
    integrity: Mapped[int] = mapped_column(Integer, nullable=False)
    availability: Mapped[int] = mapped_column(Integer, nullable=False)
    business_value: Mapped[int] = mapped_column(Integer, nullable=False)
    owner_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    client = relationship("Client")
    device = relationship("Device")
    owner_user = relationship("User", foreign_keys=[owner_user_id])

    risks = relationship("Risk", back_populates="asset", cascade="all, delete-orphan")


class Risk(Base):
    __tablename__ = "risks"

    id: Mapped[int] = mapped_column(primary_key=True)
    client_id: Mapped[int] = mapped_column(ForeignKey("clients.id", ondelete="CASCADE"), nullable=False)
    asset_id: Mapped[int] = mapped_column(ForeignKey("risk_assets.id", ondelete="CASCADE"), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    threat: Mapped[str | None] = mapped_column(String(200), nullable=True)
    vulnerability: Mapped[str | None] = mapped_column(String(200), nullable=True)
    likelihood: Mapped[int] = mapped_column(Integer, nullable=False)
    impact: Mapped[int] = mapped_column(Integer, nullable=False)
    inherent_score: Mapped[int] = mapped_column(Integer, nullable=False)
    treatment: Mapped[str | None] = mapped_column(String(20), nullable=True)
    residual_likelihood: Mapped[int | None] = mapped_column(Integer, nullable=True)
    residual_impact: Mapped[int | None] = mapped_column(Integer, nullable=True)
    residual_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="identified")
    owner_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    review_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    # 25-P3: aceptar un riesgo es una decisión de dirección. Quién, cuándo y
    # por qué quedan aquí y en el audit log.
    acceptance_justification: Mapped[str | None] = mapped_column(Text, nullable=True)
    accepted_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL", name="fk_risks_accepted_by_user_id_users"), nullable=True
    )
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    client = relationship("Client")
    asset = relationship("RiskAsset", back_populates="risks")
    owner_user = relationship("User", foreign_keys=[owner_user_id])
    controls: Mapped[list["RiskControl"]] = relationship(
        back_populates="risk", cascade="all, delete-orphan", lazy="selectin", order_by="RiskControl.id"
    )

    @property
    def inconsistencies(self) -> list[str]:
        """25-P3 · regla 3: estados que no cuadran con los controles."""
        problemas: list[str] = []
        if self.status == "treated" and not self.controls:
            problemas.append("Marcado como tratado sin controles asociados.")
        if self.treatment == "mitigate" and not self.controls:
            problemas.append("Se eligió mitigar pero no hay controles en el plan.")
        return problemas

    @property
    def review_overdue(self) -> bool:
        """25-P3 · regla 4: la fecha de revisión ya pasó (día de Lima) y sigue abierto."""
        if self.review_date is None or self.status == "closed":
            return False
        return self.review_date < (utcnow() - timedelta(hours=5)).date()
    threats: Mapped[list[Threat]] = relationship(secondary=risk_threats, lazy="selectin")
    vulnerabilities: Mapped[list[Vulnerability]] = relationship(secondary=risk_vulnerabilities, lazy="selectin")
    controls: Mapped[list["RiskControl"]] = relationship(
        back_populates="risk", cascade="all, delete-orphan", lazy="selectin", order_by="RiskControl.id"
    )

    @property
    def inconsistencies(self) -> list[str]:
        """25-P3 · regla 3: estados que no cuadran con los controles."""
        problemas: list[str] = []
        if self.status == "treated" and not self.controls:
            problemas.append("Marcado como tratado sin controles asociados.")
        if self.treatment == "mitigate" and not self.controls:
            problemas.append("Se eligió mitigar pero no hay controles en el plan.")
        return problemas

    @property
    def review_overdue(self) -> bool:
        """25-P3 · regla 4: la fecha de revisión ya pasó (día de Lima) y sigue abierto."""
        if self.review_date is None or self.status == "closed":
            return False
        return self.review_date < (utcnow() - timedelta(hours=5)).date()


class RiskControl(Base):
    """25-P3: un control del SGSI aplicado a un riesgo, con su plan de tratamiento.

    El catálogo de controles es global (`compliance_controls`); el aislamiento
    entre organizaciones lo da el riesgo, que pertenece a un cliente.
    """

    __tablename__ = "risk_controls"
    __table_args__ = (UniqueConstraint("risk_id", "control_id", name="uq_risk_control_pair"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    risk_id: Mapped[int] = mapped_column(ForeignKey("risks.id", ondelete="CASCADE"), nullable=False, index=True)
    control_id: Mapped[int] = mapped_column(ForeignKey("compliance_controls.id", ondelete="RESTRICT"), nullable=False)
    owner_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="planned", server_default="planned")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    risk: Mapped[Risk] = relationship(back_populates="controls")
    control = relationship("ComplianceControl", lazy="joined")

    @property
    def control_code(self) -> str:
        return self.control.code

    @property
    def control_title(self) -> str:
        return self.control.title
