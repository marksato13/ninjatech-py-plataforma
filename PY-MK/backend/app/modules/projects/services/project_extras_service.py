"""Reglas de los requisitos, las recomendaciones de personal y los miembros."""

from __future__ import annotations

import json

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.common import accesos
from app.common.filtro_lineas import gestiona
from app.core.time_utils import utcnow
from app.db.models.enums import AssignmentType, ProjectStatus, RoleCode, SkillStatus
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.project_recommendation import ProjectRecommendation
from app.db.models.project_requirement import ProjectRequirement
from app.db.models.skill import Skill
from app.db.models.user import User
from app.db.models.user_skill import UserSkill
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.projects.schemas import (
    ProjectMemberCreate,
    ProjectMemberRead,
    ProjectRecommendationRead,
    ProjectRequirementCreate,
    ProjectRequirementRead,
)
from app.modules.projects.services.members import lock_project, visible_internal_users


def _level_weight(level: str | None) -> float:
    if not level:
        return 1.0
    value = level.lower()
    if "lead" in value:
        return 4.0
    if "senior" in value:
        return 3.0
    if "mid" in value:
        return 2.0
    if "junior" in value:
        return 1.0
    return 1.0


def _compute_recommendations(
    db: Session, project: Project
) -> list[ProjectRecommendation]:
    requirements = db.scalars(
        select(ProjectRequirement).where(ProjectRequirement.project_id == project.id)
    ).all()

    # Sin requisitos también se borran: si no, quedarían las de una habilidad ya quitada.
    # Sin commit aquí: el borrado y las nuevas van juntas en el commit final.
    db.execute(
        delete(ProjectRecommendation).where(
            ProjectRecommendation.project_id == project.id
        )
    )

    users = db.scalars(
        select(User).where(
            User.organization_id == project.organization_id,
            User.role_code != RoleCode.CLIENT.value,
        )
    ).all()

    recommendations: list[ProjectRecommendation] = []
    for user in users:
        user_skills = db.scalars(
            select(UserSkill).where(
                UserSkill.user_id == user.id,
                UserSkill.status == SkillStatus.APPROVED,
            )
        ).all()
        if not user_skills:
            continue
        total = 0.0
        matches = []
        for requirement in requirements:
            for user_skill in user_skills:
                if user_skill.skill_id != requirement.skill_id:
                    continue
                weight = _level_weight(user_skill.level) * _level_weight(
                    requirement.level
                )
                total += weight
                matches.append({"skill_id": requirement.skill_id, "score": weight})
        if total <= 0:
            continue
        recommendations.append(
            ProjectRecommendation(
                project_id=project.id,
                user_id=user.id,
                score=total,
                status="suggested",
                reason_json=json.dumps({"matches": matches}, ensure_ascii=True),
            )
        )

    db.add_all(recommendations)
    db.commit()
    return recommendations


def create_project_requirement(
    db: Session,
    current_user: CurrentUser,
    payload: ProjectRequirementCreate,
) -> ProjectRequirementRead:
    # El bloqueo evita que dos altas a la vez repitan la habilidad.
    project = lock_project(db, payload.project_id, current_user.organization_id)
    if not project:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")

    level = (payload.level or "").strip() or None
    if level and len(level) > 50:
        raise HTTPException(status_code=422, detail="El nivel admite hasta 50 caracteres")

    skill = db.scalar(select(Skill).where(Skill.id == payload.skill_id))
    if not skill:
        raise HTTPException(status_code=404, detail="Habilidad no encontrada")

    if db.scalar(select(ProjectRequirement.id).where(
        ProjectRequirement.project_id == project.id, ProjectRequirement.skill_id == skill.id).limit(1)):
        raise HTTPException(status_code=409, detail="El proyecto ya pide esa habilidad")

    requirement = ProjectRequirement(
        project_id=payload.project_id,
        skill_id=payload.skill_id,
        level=level,
        is_required=payload.is_required,
    )
    db.add(requirement)
    db.flush()
    AuditService(db).record(
        current_user.organization_id, "project.skill_added", "projects", str(project.id), current_user.id,
        metadata_json=json.dumps({"skill_id": skill.id}),
    )
    creada = ProjectRequirementRead.model_validate(requirement)
    creada.skill_name = skill.name
    return creada


def delete_project_requirement(db: Session, current_user: CurrentUser, requirement_id: int) -> None:
    requirement = db.scalar(
        select(ProjectRequirement)
        .join(Project, Project.id == ProjectRequirement.project_id)
        .where(ProjectRequirement.id == requirement_id, Project.organization_id == current_user.organization_id)
    )
    if not requirement:
        raise HTTPException(status_code=404, detail="Habilidad no encontrada en el proyecto")
    project_id, skill_id = requirement.project_id, requirement.skill_id
    db.delete(requirement)
    db.flush()
    AuditService(db).record(
        current_user.organization_id, "project.skill_removed", "projects", str(project_id), current_user.id,
        metadata_json=json.dumps({"skill_id": skill_id}),
    )


def list_project_recommendations(
    db: Session,
    current_user: CurrentUser,
    project_id: int,
    refresh: bool,
) -> list[ProjectRecommendationRead]:
    project = db.scalar(
        select(Project).where(
            Project.id == project_id,
            Project.organization_id == current_user.organization_id,
        )
    )
    if not project:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")

    if refresh:
        # Recalcular reescribe las recomendaciones: con el módulo en solo lectura, no (37-P).
        if accesos.de_persona(db, current_user).modulos["projects"].level != "write":
            raise HTTPException(status_code=403, detail="No tienes acceso a este módulo")
        _compute_recommendations(db, project)

    results = db.execute(
        select(ProjectRecommendation, User)
        .join(User, User.id == ProjectRecommendation.user_id)
        .where(ProjectRecommendation.project_id == project.id)
    ).all()

    response: list[ProjectRecommendationRead] = []
    for recommendation, user in results:
        response.append(
            ProjectRecommendationRead(
                id=recommendation.id,
                project_id=recommendation.project_id,
                user_id=recommendation.user_id,
                score=recommendation.score,
                status=recommendation.status,
                reason_json=recommendation.reason_json,
                created_at=recommendation.created_at,
                user_name=user.full_name,
                user_email=user.email,
            )
        )
    return response


def list_project_members(
    db: Session,
    current_user: CurrentUser,
    project_id: int | None,
) -> list[ProjectMemberRead]:
    if current_user.role == RoleCode.COLLABORATOR.value:
        # Solo su propia fila: la necesita para saber si puede publicar documentos.
        # El equipo completo sigue siendo de administración.
        if project_id is None:
            raise HTTPException(status_code=403, detail="No tienes permiso para esto")
        results = db.execute(
            select(ProjectMember, User)
            .join(Project, Project.id == ProjectMember.project_id)
            .join(User, User.id == ProjectMember.user_id)
            .where(
                ProjectMember.project_id == project_id,
                ProjectMember.user_id == current_user.id,
                Project.organization_id == current_user.organization_id,
            )
        ).all()
        if not results:
            raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    elif project_id is not None:
        project = db.scalar(
            select(Project).where(
                Project.id == project_id,
                Project.organization_id == current_user.organization_id,
            )
        )
        if not project:
            raise HTTPException(status_code=404, detail="Proyecto no encontrado")
        results = db.execute(
            select(ProjectMember, User)
            .join(User, User.id == ProjectMember.user_id)
            .where(ProjectMember.project_id == project.id)
        ).all()
    else:
        # Sin filtro: devolver todos los miembros de proyectos de la org actual
        results = db.execute(
            select(ProjectMember, User)
            .join(Project, Project.id == ProjectMember.project_id)
            .join(User, User.id == ProjectMember.user_id)
            .where(Project.organization_id == current_user.organization_id)
        ).all()

    response: list[ProjectMemberRead] = []
    for member, user in results:
        response.append(
            ProjectMemberRead(
                id=member.id,
                project_id=member.project_id,
                user_id=member.user_id,
                role_in_project=member.role_in_project,
                allocation_percentage=member.allocation_percentage,
                can_publish_docs=member.can_publish_docs,
                assignment_type=member.assignment_type.value,
                is_required=member.is_required,
                joined_at=member.joined_at,
                user_name=user.full_name,
                user_email=user.email,
                user_role_code=user.role_code.value,
            )
        )
    return response


def list_project_requirements(
    db: Session,
    current_user: CurrentUser,
    project_id: int,
) -> list[ProjectRequirementRead]:
    project = db.scalar(
        select(Project).where(
            Project.id == project_id,
            Project.organization_id == current_user.organization_id,
        )
    )
    if not project:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")

    results = db.execute(
        select(ProjectRequirement, Skill)
        .join(Skill, Skill.id == ProjectRequirement.skill_id)
        .where(ProjectRequirement.project_id == project.id)
    ).all()

    response: list[ProjectRequirementRead] = []
    for requirement, skill in results:
        response.append(
            ProjectRequirementRead(
                id=requirement.id,
                project_id=requirement.project_id,
                skill_id=requirement.skill_id,
                level=requirement.level,
                is_required=requirement.is_required,
                created_at=requirement.created_at,
                skill_name=skill.name,
            )
        )
    return response


def create_project_member(
    db: Session,
    current_user: CurrentUser,
    payload: ProjectMemberCreate,
) -> dict[str, str]:
    project = lock_project(db, payload.project_id, current_user.organization_id)
    if not project:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")

    if not gestiona(db, project):
        raise HTTPException(status_code=403, detail="El equipo lo gestiona quien lleva la línea del proyecto")

    user = db.scalar(visible_internal_users(db, current_user.organization_id, [payload.user_id]))
    if not user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    existing = db.scalar(
        select(ProjectMember).where(
            ProjectMember.project_id == payload.project_id,
            ProjectMember.user_id == payload.user_id,
        )
    )
    if existing:
        return {"message": "Member already assigned"}

    try:
        assignment_type = AssignmentType(payload.assignment_type)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Tipo de asignación no válido") from exc

    member = ProjectMember(
        project_id=payload.project_id,
        user_id=payload.user_id,
        role_in_project=payload.role_in_project,
        allocation_percentage=payload.allocation_percentage,
        can_publish_docs=payload.can_publish_docs,
        assignment_type=assignment_type,
        is_required=payload.is_required,
        joined_at=utcnow(),
    )
    db.add(member)
    db.flush()
    AuditService(db).record(
        current_user.organization_id, "project.member_added", "projects", str(project.id), current_user.id,
        metadata_json=json.dumps({"user_id": user.id}),
    )
    return {"message": "Member assigned"}


def delete_project_member(db: Session, current_user: CurrentUser, member_id: int) -> None:
    fila = db.execute(
        select(ProjectMember, Project)
        .join(Project, Project.id == ProjectMember.project_id)
        .where(ProjectMember.id == member_id, Project.organization_id == current_user.organization_id)
    ).first()
    if not fila:
        raise HTTPException(status_code=404, detail="Integrante no encontrado")
    member, project = fila
    project = lock_project(db, project.id, current_user.organization_id)
    member = db.get(ProjectMember, member.id, populate_existing=True)
    if project is None or member is None:
        raise HTTPException(status_code=404, detail="Integrante no encontrado")
    if not gestiona(db, project):
        raise HTTPException(status_code=403, detail="El equipo lo gestiona quien lleva la línea del proyecto")
    otros = db.scalar(select(ProjectMember.id).where(
        ProjectMember.project_id == project.id, ProjectMember.id != member.id).limit(1))
    if project.status == ProjectStatus.ACTIVE and otros is None:
        raise HTTPException(status_code=409, detail="Un proyecto activo necesita al menos una persona")
    user_id = member.user_id
    db.delete(member)
    db.flush()
    AuditService(db).record(
        current_user.organization_id, "project.member_removed", "projects", str(project.id), current_user.id,
        metadata_json=json.dumps({"user_id": user_id}),
    )
