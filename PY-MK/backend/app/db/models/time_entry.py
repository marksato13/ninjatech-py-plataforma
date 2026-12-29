from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.time_utils import utcnow
from app.db.base import Base


class TimeEntry(Base):
    """Horas que una persona dedicó a una tarea o a una orden de trabajo (D-43).

    Son internas: el cliente nunca las recibe. `work_date` es el día de Lima en
    que se trabajó, sin hora. Se guardan en minutos para sumar sin decimales.
    `project_id` se fija al anotar: el de la tarea, o el único proyecto de la
    orden. Así el total por proyecto no cambia si luego se reorganiza la orden.
    Cada corrección o retirada queda en el registro de auditoría.
    """

    __tablename__ = "time_entries"
    __table_args__ = (
        CheckConstraint("minutes > 0 AND minutes <= 1440", name="minutes"),
        Index("ix_time_entries_org_user_date", "organization_id", "user_id", "work_date"),
        Index("ix_time_entries_project", "project_id"),
        Index("ix_time_entries_task", "task_id"),
        Index("ix_time_entries_work_order", "work_order_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[int] = mapped_column(ForeignKey("organizations.id"), nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    # Si se borra la tarea o la orden, las horas siguen contando para la persona y el proyecto.
    task_id: Mapped[int | None] = mapped_column(ForeignKey("project_tasks.id", ondelete="SET NULL"), nullable=True)
    work_order_id: Mapped[int | None] = mapped_column(ForeignKey("work_orders.id", ondelete="SET NULL"), nullable=True)
    project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    work_date: Mapped[date] = mapped_column(Date, nullable=False)
    minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow, onupdate=utcnow)
