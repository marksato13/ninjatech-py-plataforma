"""Metas personales. No conceden permisos sobre los datos del indicador."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user
from app.common.deps.database import get_db
from app.modules.dashboard.schemas.goal import Goal
from app.modules.dashboard.services import goal_service as service

router = APIRouter(prefix="/dashboard-goals", tags=["dashboard"])


@router.get("")
def my_goals(actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)) -> list[Goal]:
    return service.my_goals(db, actor)


@router.put("")
def save_goal(payload: Goal, actor: CurrentUser = Depends(get_current_user),
              db: Session = Depends(get_db)) -> Goal:
    return service.save_goal(db, actor, payload)
