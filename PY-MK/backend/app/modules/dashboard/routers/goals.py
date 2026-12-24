"""Metas personales. No conceden permisos sobre los datos del indicador."""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user
from app.common.deps.database import get_db
from app.db.models.dashboard_goal import DashboardGoal
from app.db.models.enums import RoleCode
from app.db.models.user import User
from app.modules.audit.services.audit_service import AuditService
from app.modules.navigation.menus import menus_de

router = APIRouter(prefix="/dashboard-goals", tags=["dashboard"])


class Goal(BaseModel):
    model_config = ConfigDict(extra="forbid")

    metric: Literal["direction", "operations", "sales", "dev", "sec", "work", "client", "partner"]
    scope: Literal["todo", "dev", "sec"]
    target: int | None = Field(strict=True, ge=0, le=999999)


def _visible(db: Session, actor: CurrentUser) -> set[tuple[str, str]]:
    menus = menus_de(db, actor)
    portal = set(menus["portal"] or ())
    staff = set(menus["staff"] or ()) - set(menus["blocked"])
    if actor.role == RoleCode.CLIENT:
        return {("client", "todo")} if {"/portal", "/portal/documents"} <= portal else set()
    if actor.role == RoleCode.PARTNER:
        return {("partner", "todo")} if "/portal/projects" in portal else set()
    if "/dashboard" not in staff:
        return set()
    if actor.role == RoleCode.COLLABORATOR:
        return {("work", "todo")} if "/dashboard/mis-tareas" in staff else set()
    if actor.role not in (RoleCode.ADMIN, RoleCode.SUPER_ADMIN):
        return set()
    families = set(menus["families"])
    scopes = families | {"todo"}
    allowed = set()
    if "/dashboard/support-tickets" in staff:
        if actor.role == RoleCode.SUPER_ADMIN:
            allowed.update(("direction", scope) for scope in scopes)
        if "dev" in families:
            allowed.add(("dev", "dev"))
    if {"/dashboard/leads", "/dashboard/services"} <= staff:
        allowed.update(("sales", scope) for scope in scopes)
    if "/dashboard/projects" in staff:
        allowed.update(("operations", scope) for scope in scopes)
    if "sec" in families and "/dashboard/risks" in staff:
        allowed.add(("sec", "sec"))
    return allowed


def _mine(actor: CurrentUser):
    return select(DashboardGoal).where(
        DashboardGoal.organization_id == actor.organization_id,
        DashboardGoal.user_id == actor.id,
        DashboardGoal.role_code == actor.role,
    )


@router.get("")
def my_goals(actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)) -> list[Goal]:
    visible = _visible(db, actor)
    return [
        Goal(metric=row.metric, scope=row.scope, target=row.target)
        for row in db.scalars(_mine(actor).order_by(DashboardGoal.id))
        if (row.metric, row.scope) in visible
    ]


@router.put("")
def save_goal(payload: Goal, actor: CurrentUser = Depends(get_current_user),
              db: Session = Depends(get_db)) -> Goal:
    if (payload.metric, payload.scope) not in _visible(db, actor):
        raise HTTPException(403, "Esta meta no está disponible para tu perfil y selección.")
    # Serializar dos primeras altas de la misma persona en distintas pestañas.
    db.execute(select(User.id).where(User.organization_id == actor.organization_id,
                                     User.id == actor.id).with_for_update()).scalar_one()
    row = db.scalar(_mine(actor).where(DashboardGoal.metric == payload.metric,
                                       DashboardGoal.scope == payload.scope))
    if (row.target if row else None) == payload.target:
        return payload
    if payload.target is None:
        db.delete(row)
    elif row is None:
        db.add(DashboardGoal(organization_id=actor.organization_id, user_id=actor.id,
                             role_code=actor.role, **payload.model_dump()))
    else:
        row.target = payload.target
    AuditService(db).record(actor.organization_id, "goal.cleared" if payload.target is None else "goal.saved",
                            "dashboard_goal", f"{payload.metric}/{payload.scope}", actor.id)
    db.commit()
    return payload
