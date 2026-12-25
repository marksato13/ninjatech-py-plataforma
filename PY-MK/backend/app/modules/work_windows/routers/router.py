"""Ventanas de trabajo: pedir, decidir y seguir su ejecución. Las normas están en el servicio."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.work_windows.schemas import (
    WorkWindowCreate,
    WorkWindowDecision,
    WorkWindowRead,
    WorkWindowStatus,
    WorkWindowStatusChange,
)
from app.modules.work_windows.services import work_window_service as service
from app.modules.work_windows.services.work_window_service import STAFF

router = APIRouter(prefix="/work-windows", tags=["work-windows"])


@router.get("/", response_model=list[WorkWindowRead])
def list_work_windows(
    project_id: int | None = None,
    window_status: WorkWindowStatus | None = None,
    current_user: CurrentUser = Depends(require_roles(*STAFF, RoleCode.CLIENT.value)),
    db: Session = Depends(get_db),
) -> list[WorkWindowRead]:
    return service.list_work_windows(db, current_user, project_id, window_status)


@router.get("/{window_id}", response_model=WorkWindowRead)
def get_work_window(
    window_id: int,
    current_user: CurrentUser = Depends(require_roles(*STAFF, RoleCode.CLIENT.value)),
    db: Session = Depends(get_db),
) -> WorkWindowRead:
    return service.get_work_window(db, current_user, window_id)


@router.post("/", response_model=WorkWindowRead, status_code=status.HTTP_201_CREATED)
def request_work_window(
    payload: WorkWindowCreate,
    current_user: CurrentUser = Depends(require_roles(*STAFF)),
    db: Session = Depends(get_db),
) -> WorkWindowRead:
    return service.request_work_window(db, current_user, payload)


@router.post("/{window_id}/decision", response_model=WorkWindowRead)
def decide_work_window(
    window_id: int,
    payload: WorkWindowDecision,
    current_user: CurrentUser = Depends(require_roles(RoleCode.CLIENT.value)),
    db: Session = Depends(get_db),
) -> WorkWindowRead:
    return service.decide_work_window(db, current_user, window_id, payload)


@router.post("/{window_id}/status", response_model=WorkWindowRead)
def change_work_window_status(
    window_id: int,
    payload: WorkWindowStatusChange,
    current_user: CurrentUser = Depends(require_roles(*STAFF)),
    db: Session = Depends(get_db),
) -> WorkWindowRead:
    return service.change_work_window_status(db, current_user, window_id, payload)
