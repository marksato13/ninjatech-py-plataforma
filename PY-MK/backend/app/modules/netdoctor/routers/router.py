"""Guía de diagnóstico y catálogo de problemas de red."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.modules.netdoctor.guided_tree import GUIDED_TREE
from app.modules.netdoctor.schemas import NetdoctorIssueRead
from app.modules.netdoctor.services import netdoctor_service as service
from app.modules.netdoctor.services.netdoctor_service import ROLES

router = APIRouter(prefix="/netdoctor", tags=["netdoctor"])


@router.get("/guided-tree")
def get_guided_tree(_: CurrentUser = Depends(require_roles(*ROLES))) -> dict:
    return GUIDED_TREE


@router.get("/issues", response_model=list[NetdoctorIssueRead])
def list_issues(
    category: str | None = None,
    vendor: str | None = None,
    user: CurrentUser = Depends(require_roles(*ROLES)),
    db: Session = Depends(get_db),
):
    return service.list_issues(db, category, vendor)


@router.get("/issues/{code}", response_model=NetdoctorIssueRead)
def get_issue(code: str, user: CurrentUser = Depends(require_roles(*ROLES)), db: Session = Depends(get_db)):
    return service.get_issue(db, code)
