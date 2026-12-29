"""Gestiona capacidad comercial sin conceder acceso al servicio ni a proyectos."""

from __future__ import annotations

import json

from fastapi import HTTPException
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.common.filtro_lineas import limite
from app.common.modulos_persona import apagados, exigir_destino, permite_destino
from app.common.skill_levels import display_level
from app.db.models.enums import RoleCode, SkillStatus, UserStatus
from app.db.models.service import Service
from app.db.models.service_capability import ServiceProvider, ServiceRequiredSkill
from app.db.models.skill import Skill
from app.db.models.user import User
from app.db.models.user_skill import UserSkill
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.services import offers, revisiones
from app.modules.services.schemas.capability import (
    PersonalRequirement, PersonalService, ServiceCapabilities, ServiceProviderOption, ServiceSkillOption,
)

PROVIDER_ROLES = (RoleCode.SUPER_ADMIN, RoleCode.ADMIN, RoleCode.COLLABORATOR, RoleCode.PARTNER)


def _eligible(user: User) -> bool:
    return user.role_code in PROVIDER_ROLES and user.is_active and user.status == UserStatus.ACTIVE and user.archived_at is None


def _people(db: Session, actor: CurrentUser):
    stmt = select(User).where(User.organization_id == actor.organization_id)
    if (scope := limite(db)) is not None:
        stmt = stmt.where(User.id.in_(scope.personas()))
    return stmt


def _evidence(db: Session, user_ids: set[int], skill_ids: set[int]) -> dict[int, dict[int, int]]:
    if not user_ids or not skill_ids:
        return {}
    rows = db.execute(select(UserSkill.user_id, UserSkill.skill_id, UserSkill.level).where(
        UserSkill.user_id.in_(user_ids), UserSkill.skill_id.in_(skill_ids), UserSkill.status == SkillStatus.APPROVED
    ))
    result: dict[int, dict[int, int]] = {}
    for uid, sid, raw in rows:
        level = display_level(raw)
        if level in {"1", "2", "3", "4", "5"}:
            skills = result.setdefault(uid, {})
            skills[sid] = max(skills.get(sid, 0), int(level))
    return result


def personal_services(db: Session, actor: CurrentUser) -> list[PersonalService]:
    """Solo vínculos propios. El enlace habilita esta ficha mínima, incluso en ofertas internas."""
    services = db.scalars(
        select(Service).join(ServiceProvider, ServiceProvider.service_id == Service.id)
        .where(ServiceProvider.user_id == actor.id, ServiceProvider.organization_id == actor.organization_id,
               Service.organization_id == actor.organization_id, Service.active.is_(True))
        .order_by(Service.title, Service.id)
    )
    training = "training" not in apagados(db, actor)
    items = {s.id: PersonalService(id=s.id, title=s.title, requirements=[] if training else None)
             for s in services if offers.in_window(s)}
    if not items or not training:
        return list(items.values())

    requirements = db.execute(
        select(ServiceRequiredSkill.service_id, Skill.id, Skill.name, ServiceRequiredSkill.minimum_level)
        .join(Skill, Skill.id == ServiceRequiredSkill.skill_id)
        .where(ServiceRequiredSkill.organization_id == actor.organization_id,
               ServiceRequiredSkill.service_id.in_(items), Skill.is_active.is_(True))
        .order_by(Skill.name, Skill.id)
    ).all()
    levels = _evidence(db, {actor.id}, {row[1] for row in requirements}).get(actor.id, {})
    for service_id, skill_id, name, minimum in requirements:
        items[service_id].requirements.append(PersonalRequirement(
            name=name, minimum_level=minimum, approved_level=levels.get(skill_id)
        ))
    return list(items.values())


def read(db: Session, actor: CurrentUser, service_id: int) -> ServiceCapabilities:
    revisiones.servicio(db, actor, service_id)
    required = dict(db.execute(select(ServiceRequiredSkill.skill_id, ServiceRequiredSkill.minimum_level).where(
        ServiceRequiredSkill.organization_id == actor.organization_id, ServiceRequiredSkill.service_id == service_id
    )).all())
    catalog = db.scalars(select(Skill).where(or_(Skill.is_active.is_(True), Skill.id.in_(required))).order_by(Skill.name, Skill.id))
    skills = [ServiceSkillOption(id=row.id, name=row.name, active=row.is_active, minimum_level=required.get(row.id)) for row in catalog]

    if not permite_destino(db, actor, "users"):
        return ServiceCapabilities(skills=skills)

    linked = set(db.scalars(select(ServiceProvider.user_id).where(
        ServiceProvider.organization_id == actor.organization_id, ServiceProvider.service_id == service_id
    )))
    rows = db.scalars(_people(db, actor).where(or_(User.role_code.in_(PROVIDER_ROLES), User.id.in_(linked)))
                      .order_by(User.full_name, User.id))
    people = [row for row in rows if _eligible(row) or row.id in linked]
    training = permite_destino(db, actor, "training")
    assigned = {row.id for row in people if row.id in linked and _eligible(row)}
    needed = {item.id for item in skills if item.active and item.id in required}
    verified = _evidence(db, assigned, needed) if training else {}
    return ServiceCapabilities(skills=skills, profiles=[
        ServiceProviderOption(id=row.id, name=row.full_name, role=row.role_code, active=_eligible(row),
                              linked=row.id in linked, approved_levels=verified.get(row.id, {}) if training and row.id in assigned else None)
        for row in people
    ])


def _audit(db: Session, actor: CurrentUser, service_id: int, action: str, **changes: int) -> None:
    AuditService(db).record(actor.organization_id, f"service.{action}", "services", str(service_id), actor.id,
                            metadata_json=json.dumps(changes))


def set_skill(db: Session, actor: CurrentUser, service_id: int, skill_id: int, level: int | None) -> None:
    revisiones.servicio(db, actor, service_id, bloquear=True)
    link = db.get(ServiceRequiredSkill, (service_id, skill_id))
    if level is None:
        if link:
            db.delete(link)
            _audit(db, actor, service_id, "skill_unlinked", skill_id=skill_id)
        return

    skill = db.get(Skill, skill_id)
    if skill is None or not skill.is_active:
        raise HTTPException(404, "Habilidad activa no encontrada")
    if link and link.minimum_level == level:
        return
    if link:
        link.minimum_level = level
    else:
        db.add(ServiceRequiredSkill(service_id=service_id, skill_id=skill_id,
                                    organization_id=actor.organization_id, minimum_level=level))
    _audit(db, actor, service_id, "skill_linked", skill_id=skill_id, minimum_level=level)


def set_provider(db: Session, actor: CurrentUser, service_id: int, user_id: int, *, linked: bool) -> None:
    exigir_destino(db, actor, "users")
    revisiones.servicio(db, actor, service_id, bloquear=True)
    person = db.scalar(_people(db, actor).where(User.id == user_id))
    if person is None or (linked and not _eligible(person)):
        raise HTTPException(404, "Perfil disponible no encontrado")
    row = db.get(ServiceProvider, (service_id, user_id))
    if linked and row is None:
        db.add(ServiceProvider(service_id=service_id, user_id=user_id, organization_id=actor.organization_id))
        _audit(db, actor, service_id, "provider_linked", user_id=user_id)
    elif not linked and row is not None:
        db.delete(row)
        _audit(db, actor, service_id, "provider_unlinked", user_id=user_id)
