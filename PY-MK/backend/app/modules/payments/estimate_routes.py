"""El colaborador solo propone sus horas. El resto del flujo es de administración."""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.payments import estimate_schemas as sc
from app.modules.payments.estimator import Estimator

router = APIRouter(prefix="/projects/{project_id}/estimate", tags=["estimates"])
_admin = require_roles(RoleCode.ADMIN.value, RoleCode.SUPER_ADMIN.value)
_team = require_roles(RoleCode.COLLABORATOR.value)


@router.get("", response_model=sc.Overview)
def get_estimate(project_id: int, user: CurrentUser = Depends(_admin), db: Session = Depends(get_db)):
    return Estimator(db, user, project_id).view()


@router.post("", status_code=201, response_model=sc.Overview)
def add_version(project_id: int, data: sc.Draft, user: CurrentUser = Depends(_admin), db: Session = Depends(get_db)):
    return Estimator(db, user, project_id, write=True).save(data)


@router.post("/review", response_model=sc.Overview)
def review(project_id: int, data: sc.Change, user: CurrentUser = Depends(_admin), db: Session = Depends(get_db)):
    return Estimator(db, user, project_id, write=True).decide(data)


@router.post("/milestones", status_code=201, response_model=sc.Overview)
def confirm_plan(project_id: int, data: sc.Proposal, user: CurrentUser = Depends(_admin), db: Session = Depends(get_db)):
    return Estimator(db, user, project_id, write=True).publish(data)


@router.put("/hours", response_model=sc.Hours)
def suggest_hours(project_id: int, data: sc.Hours, user: CurrentUser = Depends(_team), db: Session = Depends(get_db)):
    return Estimator(db, user, project_id, write=True, hours_only=True).suggest(data)
