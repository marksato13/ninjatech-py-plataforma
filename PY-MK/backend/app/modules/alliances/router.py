"""Alianzas de proyecto, con liquidaciones registradas en moneda menor."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user
from app.common.deps.database import get_db
from app.modules.alliances import service
from app.modules.alliances.profit import Agreement
from app.modules.alliances.schemas import PartnerInput, AssignmentInput, DeliveryInput, SettlementInput

router = APIRouter(prefix="/alliances", tags=["alliances"])


@router.get("/projects")
def my_projects(with_counts: bool = False, actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.my_projects(db, actor, with_counts)


@router.get("/projects/{project_id}")
def project_view(project_id: int, actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.project_view(db, actor, project_id)


@router.post("/partners")
def create_partner(payload: PartnerInput, actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.create_partner(db, actor, payload)


@router.post("/projects/{project_id}/assignments")
def create_assignment(project_id: int, payload: AssignmentInput,
                      actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.create_assignment(db, actor, project_id, payload)


@router.post("/projects/{project_id}/deliveries")
def create_delivery(project_id: int, payload: DeliveryInput,
                    actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.create_delivery(db, actor, project_id, payload)


@router.post("/projects/{project_id}/settlements")
def create_settlement(project_id: int, payload: SettlementInput,
                      actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.create_settlement(db, actor, project_id, payload)


@router.get("/projects/{project_id}/profit")
def profit_history(project_id: int, actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.profit_history(db, actor, project_id)


@router.post("/projects/{project_id}/profit/agreements")
def save_profit_agreement(project_id: int, payload: Agreement,
                          actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.save_profit_agreement(db, actor, project_id, payload)


@router.post("/projects/{project_id}/profit/{agreement_id}/confirm")
def confirm_profit(project_id: int, agreement_id: int,
                   actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.confirm_profit(db, actor, project_id, agreement_id)
