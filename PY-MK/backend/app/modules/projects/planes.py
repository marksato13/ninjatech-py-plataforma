"""Consultas del plan del proyecto que usan otros módulos."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models.project_plan import ProjectPlan


def plan_aprobado(db: Session, project_id: int) -> int | None:
    return db.scalar(select(ProjectPlan.id).where(ProjectPlan.project_id == project_id, ProjectPlan.status == "approved"))
