"""Reglas de Habilidades: catálogo, nivel de cada persona y validación."""

from __future__ import annotations

import json

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.common.skill_levels import display_level
from app.common.verification import revoke_verification_if_changed
from app.core.time_utils import utcnow
from app.db.models.enums import RoleCode, SkillStatus
from app.db.models.skill import Skill
from app.db.models.user import User
from app.db.models.user_skill import UserSkill
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.skills.schemas import (
    SkillCreate,
    SkillRead,
    UserSkillCreate,
    UserSkillRead,
    UserSkillUpdate,
    UserSkillVerify,
)


def list_skills(db: Session) -> list[SkillRead]:
    return [
        SkillRead.model_validate(item)
        for item in db.scalars(select(Skill).where(Skill.is_active == True)).all()
    ]


def create_skill(db: Session, current_user: CurrentUser, payload: SkillCreate) -> SkillRead:
    existing = db.scalar(select(Skill).where(Skill.name == payload.name))
    if existing:
        return SkillRead.model_validate(existing)
    skill = Skill(name=payload.name, category=payload.category, is_active=True)
    db.add(skill)
    db.commit()
    db.refresh(skill)
    AuditService(db).record(
        current_user.organization_id,
        "skill.created",
        "skills",
        str(skill.id),
        current_user.id,
        metadata_json=json.dumps({"name": skill.name}, ensure_ascii=True),
    )
    return SkillRead.model_validate(skill)


def list_user_skills(db: Session, current_user: CurrentUser) -> list[UserSkillRead]:
    # Antes el super_admin no pasaba por el filtro de organizacion y veia las
    # skills de todas. Ahora todos los roles quedan dentro de la suya.
    stmt = (
        select(UserSkill, Skill.name)
        .join(Skill, Skill.id == UserSkill.skill_id)
        .join(User, User.id == UserSkill.user_id)
        .where(User.organization_id == current_user.organization_id)
    )
    if current_user.role not in (RoleCode.ADMIN.value, RoleCode.SUPER_ADMIN.value):
        stmt = stmt.where(UserSkill.user_id == current_user.id)

    rows = db.execute(stmt).all()
    response: list[UserSkillRead] = []
    for item, skill_name in rows:
        response.append(
            UserSkillRead(
                id=item.id,
                user_id=item.user_id,
                skill_id=item.skill_id,
                skill_name=skill_name,
                level=item.level,
                status=item.status.value,
                verified_by=item.verified_by,
                verified_at=item.verified_at,
                rejection_reason=item.rejection_reason,
                created_at=item.created_at,
            )
        )
    return response


def create_user_skill(
    db: Session,
    current_user: CurrentUser,
    payload: UserSkillCreate,
) -> UserSkillRead:
    user_id = payload.user_id or current_user.id
    if user_id != current_user.id:
        if current_user.role != RoleCode.SUPER_ADMIN.value:
            raise HTTPException(status_code=403, detail="No tienes permiso para esto")
        target_user = db.scalar(select(User).where(User.id == user_id))
        if (
            not target_user
            or target_user.organization_id != current_user.organization_id
        ):
            raise HTTPException(status_code=404, detail="Usuario no encontrado")

    skill = db.scalar(select(Skill).where(Skill.id == payload.skill_id))
    if not skill:
        raise HTTPException(status_code=404, detail="Habilidad no encontrada")

    existing = db.scalar(
        select(UserSkill).where(
            UserSkill.user_id == user_id, UserSkill.skill_id == payload.skill_id
        )
    )
    if existing:
        return UserSkillRead(
            id=existing.id,
            user_id=existing.user_id,
            skill_id=existing.skill_id,
            skill_name=skill.name,
            level=existing.level,
            status=existing.status.value,
            verified_by=existing.verified_by,
            verified_at=existing.verified_at,
            rejection_reason=existing.rejection_reason,
            created_at=existing.created_at,
        )

    user_skill = UserSkill(
        user_id=user_id,
        skill_id=payload.skill_id,
        level=payload.level,
        status=SkillStatus.PENDING,
    )
    db.add(user_skill)
    db.commit()
    db.refresh(user_skill)
    AuditService(db).record(
        current_user.organization_id,
        "user_skill.created",
        "user_skills",
        str(user_skill.id),
        current_user.id,
        metadata_json=json.dumps(
            {"user_id": user_skill.user_id, "skill_id": user_skill.skill_id},
            ensure_ascii=True,
        ),
    )
    return UserSkillRead(
        id=user_skill.id,
        user_id=user_skill.user_id,
        skill_id=user_skill.skill_id,
        skill_name=skill.name,
        level=user_skill.level,
        status=user_skill.status.value,
        verified_by=user_skill.verified_by,
        verified_at=user_skill.verified_at,
        rejection_reason=user_skill.rejection_reason,
        created_at=user_skill.created_at,
    )


def update_user_skill(
    db: Session,
    current_user: CurrentUser,
    user_skill_id: int,
    payload: UserSkillUpdate,
) -> UserSkillRead:
    user_skill = db.scalar(select(UserSkill).where(UserSkill.id == user_skill_id))
    if not user_skill:
        raise HTTPException(status_code=404, detail="Habilidad de la persona no encontrada")
    if user_skill.user_id != current_user.id:
        if current_user.role not in (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value):
            raise HTTPException(status_code=403, detail="No tienes permiso para esto")
        target_user = db.scalar(select(User).where(User.id == user_skill.user_id))
        if (
            not target_user
            or target_user.organization_id != current_user.organization_id
        ):
            raise HTTPException(status_code=404, detail="Usuario no encontrado")

    # 21-P-01 / 17-P-04 — `level` es el vector directo del problema:
    # se aprueba "basico" y se edita a "experto" sin nueva revision.
    # Cambiar solo la representación de una etiqueta equivalente conserva la decisión.
    previous = display_level(user_skill.level)
    changed = payload.level is not None and payload.level != previous
    revoked = revoke_verification_if_changed(
        user_skill,
        {"level": payload.level} if changed else {},
        material_fields=("level",),
        pending_value=SkillStatus.PENDING,
    )

    if payload.level is not None:
        user_skill.level = payload.level
    db.add(user_skill)
    AuditService(db).record(
        current_user.organization_id,
        "user_skill.updated",
        "user_skills",
        str(user_skill.id),
        current_user.id,
        metadata_json=json.dumps(
            {
                "user_id": user_skill.user_id,
                "skill_id": user_skill.skill_id,
                "verification_revoked": bool(revoked),
                "level_changed": changed,
                "changed_fields": revoked,
            },
            ensure_ascii=True,
        ),
    )

    skill_name = db.scalar(select(Skill.name).where(Skill.id == user_skill.skill_id))
    return UserSkillRead(
        id=user_skill.id,
        user_id=user_skill.user_id,
        skill_id=user_skill.skill_id,
        skill_name=skill_name,
        level=user_skill.level,
        status=user_skill.status.value,
        verified_by=user_skill.verified_by,
        verified_at=user_skill.verified_at,
        rejection_reason=user_skill.rejection_reason,
        created_at=user_skill.created_at,
    )


def verify_user_skill(
    db: Session,
    current_user: CurrentUser,
    user_skill_id: int,
    payload: UserSkillVerify,
) -> UserSkillRead:
    user_skill = db.scalar(
        select(UserSkill)
        .join(User, User.id == UserSkill.user_id)
        .where(UserSkill.id == user_skill_id, User.organization_id == current_user.organization_id)
        .with_for_update(of=UserSkill)
        .execution_options(populate_existing=True)
    )
    if not user_skill:
        raise HTTPException(status_code=404, detail="Habilidad de la persona no encontrada")

    target_user = db.scalar(select(User).where(User.id == user_skill.user_id))
    if not target_user or target_user.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    if payload.only_if_pending:
        if user_skill.user_id == current_user.id:
            raise HTTPException(status_code=403, detail="No puedes validar una solicitud propia en lote")
        if user_skill.status != SkillStatus.PENDING:
            raise HTTPException(status_code=409, detail="Otra revisión ya resolvió esta solicitud")

    try:
        status_value = SkillStatus(payload.status)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Estado no válido") from exc

    user_skill.status = status_value
    user_skill.rejection_reason = (
        payload.rejection_reason if status_value == SkillStatus.REJECTED else None
    )
    user_skill.verified_by = current_user.id
    user_skill.verified_at = utcnow()
    db.add(user_skill)
    # La decisión y su auditoría se confirman juntas.
    AuditService(db).record(
        current_user.organization_id,
        f"user_skill.{user_skill.status.value}",
        "user_skills",
        str(user_skill.id),
        current_user.id,
        metadata_json=json.dumps(
            {
                "user_id": user_skill.user_id,
                "skill_id": user_skill.skill_id,
                "rejection_reason": user_skill.rejection_reason,
            },
            ensure_ascii=True,
        ),
    )

    skill_name = db.scalar(select(Skill.name).where(Skill.id == user_skill.skill_id))
    return UserSkillRead(
        id=user_skill.id,
        user_id=user_skill.user_id,
        skill_id=user_skill.skill_id,
        skill_name=skill_name,
        level=user_skill.level,
        status=user_skill.status.value,
        verified_by=user_skill.verified_by,
        verified_at=user_skill.verified_at,
        rejection_reason=user_skill.rejection_reason,
        created_at=user_skill.created_at,
    )


def pending_approvals_count(db: Session, current_user: CurrentUser) -> dict[str, int]:
    skill_count = db.scalar(
        select(func.count(UserSkill.id))
        .join(User, User.id == UserSkill.user_id)
        .where(
            User.organization_id == current_user.organization_id,
            UserSkill.status == SkillStatus.PENDING,
        )
    ) or 0

    from app.db.models.enums import CertificationStatus
    from app.db.models.user_certification import UserCertification

    certification_count = db.scalar(
        select(func.count(UserCertification.id))
        .join(User, User.id == UserCertification.user_id)
        .where(
            User.organization_id == current_user.organization_id,
            UserCertification.status == CertificationStatus.PENDING,
        )
    ) or 0
    return {"pending": skill_count + certification_count}
