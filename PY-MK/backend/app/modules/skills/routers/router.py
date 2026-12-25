"""Catálogo de habilidades, las de cada persona y su validación."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.skills.schemas import (
    SkillCreate,
    SkillRead,
    UserSkillCreate,
    UserSkillRead,
    UserSkillUpdate,
    UserSkillVerify,
)
from app.modules.skills.services import skill_service as service

router = APIRouter(prefix="/skills", tags=["skills"])


@router.get("/", response_model=list[SkillRead])
def list_skills(db: Session = Depends(get_db)) -> list[SkillRead]:
    return service.list_skills(db)


@router.post("/", response_model=SkillRead, status_code=status.HTTP_201_CREATED)
def create_skill(
    payload: SkillCreate,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SkillRead:
    return service.create_skill(db, current_user, payload)


@router.get("/user-skills", response_model=list[UserSkillRead])
def list_user_skills(
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[UserSkillRead]:
    return service.list_user_skills(db, current_user)


@router.post(
    "/user-skills", response_model=UserSkillRead, status_code=status.HTTP_201_CREATED
)
def create_user_skill(
    payload: UserSkillCreate,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserSkillRead:
    return service.create_user_skill(db, current_user, payload)


@router.put("/user-skills/{user_skill_id}", response_model=UserSkillRead)
def update_user_skill(
    user_skill_id: int,
    payload: UserSkillUpdate,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserSkillRead:
    return service.update_user_skill(db, current_user, user_skill_id, payload)


@router.post("/user-skills/{user_skill_id}/verify", response_model=UserSkillRead)
def verify_user_skill(
    user_skill_id: int,
    payload: UserSkillVerify,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> UserSkillRead:
    return service.verify_user_skill(db, current_user, user_skill_id, payload)


@router.get("/approvals/pending-count", response_model=dict[str, int])
def pending_approvals_count(
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    return service.pending_approvals_count(db, current_user)
