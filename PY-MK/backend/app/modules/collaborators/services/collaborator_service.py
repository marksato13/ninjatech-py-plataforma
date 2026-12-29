"""Reglas de las fichas: quién las ve, quién las edita y la foto."""

from __future__ import annotations

import json
import secrets

from fastapi import HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.enlaces import enlace_web
from app.common.filtro_lineas import limite
from app.common.storage import IMAGE_TYPES, storage
from app.db.models.collaborator_profile import CollaboratorProfile
from app.db.models.enums import RoleCode, SkillStatus
from app.db.models.skill import Skill
from app.db.models.user import User
from app.db.models.user_skill import UserSkill
from app.db.repositories.base import Repository
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.collaborators.schemas import CollaboratorCreate, CollaboratorRead, CollaboratorUpdate


_NOMBRES = {
    "position_title": "El cargo", "bio": "La descripción", "skills_json": "La lista de habilidades",
    "seniority": "La experiencia", "availability_status": "La disponibilidad", "area": "El área",
    "photo_url": "La dirección de la foto", "portfolio_url": "La dirección del portafolio",
    "phone": "El teléfono", "cv_url": "La dirección del CV",
}

_ENLACES = ("photo_url", "portfolio_url", "cv_url")


def _comprobar_enlaces(valores: dict, profile: CollaboratorProfile | None = None) -> None:
    for campo in _ENLACES:
        if campo in valores:
            valores[campo] = enlace_web(valores[campo], getattr(profile, campo, None))


def _comprobar_largos(valores: dict) -> None:
    """Los límites son los de la base: sin esto, un texto largo acaba en error interno."""
    for campo, nombre in _NOMBRES.items():
        maximo = CollaboratorProfile.__table__.c[campo].type.length
        if len(valores.get(campo) or "") > maximo:
            raise HTTPException(status_code=422, detail=f"{nombre} admite hasta {maximo} caracteres")


def _ficha(db: Session, current_user: CurrentUser, profile_id: int) -> CollaboratorProfile:
    """La ficha, si es de su organización; un colaborador solo cambia la suya."""
    profile = Repository(db).get_by_id(CollaboratorProfile, profile_id)
    if not profile:
        raise HTTPException(status_code=404, detail="Ficha de colaborador no encontrada")
    user = Repository(db).get_by_id(User, profile.user_id)
    if not user or user.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Ficha de colaborador no encontrada")
    if current_user.role == RoleCode.COLLABORATOR.value and profile.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Solo puedes editar tu propia ficha")
    return profile


def _registrar(db: Session, current_user: CurrentUser, accion: str, profile_id: int, **datos) -> None:
    AuditService(db).record(current_user.organization_id, accion, "collaborator_profiles",
                            str(profile_id), current_user.id, metadata_json=json.dumps(datos))


def list_collaborators(db: Session, current_user: CurrentUser) -> list[CollaboratorRead]:
    stmt = (
        select(CollaboratorProfile, User.full_name)
        .join(User, CollaboratorProfile.user_id == User.id)
        .where(User.organization_id == current_user.organization_id)
    )
    filas = db.execute(stmt).all()
    # Las skills se piden solo para los usuarios ya filtrados por organización: una
    # consulta, sin N+1, y nunca de otra organización. Solo aprobadas, como la matriz.
    ids = [perfil.user_id for perfil, _ in filas]
    skills: dict[int, list[str]] = {i: [] for i in ids}
    if ids:
        for user_id, nombre in db.execute(
            select(UserSkill.user_id, Skill.name)
            .join(Skill, Skill.id == UserSkill.skill_id)
            .where(UserSkill.user_id.in_(ids), UserSkill.status == SkillStatus.APPROVED)
            .order_by(Skill.name)
        ):
            skills[user_id].append(nombre)
    return [
        CollaboratorRead.model_validate(perfil).model_copy(
            update={"full_name": nombre, "approved_skills": skills.get(perfil.user_id, [])}
        )
        for perfil, nombre in filas
    ]


def create_collaborator(
    db: Session, current_user: CurrentUser, payload: CollaboratorCreate
) -> tuple[CollaboratorRead, bool]:
    """La ficha y si es nueva: quien ya la tiene recibe la suya."""
    users = select(User).where(User.id == payload.user_id,
                               User.organization_id == current_user.organization_id,
                               User.role_code == RoleCode.COLLABORATOR)
    if (restriction := limite(db)) is not None:
        users = users.where(User.id.in_(restriction.personas()))
    user = db.scalar(users.with_for_update(of=User))
    if user is None:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    existing = db.scalar(select(CollaboratorProfile).where(CollaboratorProfile.user_id == user.id))
    if existing is not None:
        return CollaboratorRead.model_validate(existing), False
    valores = payload.model_dump()
    _comprobar_largos(valores)
    _comprobar_enlaces(valores)
    profile = CollaboratorProfile(**valores)
    db.add(profile)
    db.flush()
    AuditService(db).record(current_user.organization_id, "collaborator.created",
                            "collaborator_profiles", str(profile.id), current_user.id)
    return CollaboratorRead.model_validate(profile), True


def update_collaborator(
    db: Session,
    current_user: CurrentUser,
    profile_id: int,
    payload: CollaboratorUpdate,
) -> CollaboratorRead:
    profile = _ficha(db, current_user, profile_id)
    valores = payload.model_dump(exclude_unset=True)
    _comprobar_largos(valores)
    _comprobar_enlaces(valores, profile)
    cambios = sorted(campo for campo, valor in valores.items() if getattr(profile, campo) != valor)
    if cambios:
        for campo in cambios:
            setattr(profile, campo, valores[campo])
        db.flush()
        _registrar(db, current_user, "collaborator.updated", profile.id, campos=cambios)
    return CollaboratorRead.model_validate(profile)


async def upload_collaborator_photo(
    db: Session,
    current_user: CurrentUser,
    profile_id: int,
    file: UploadFile,
) -> CollaboratorRead:
    profile = _ficha(db, current_user, profile_id)

    saved = await storage.save(
        file,
        f"organizations/{current_user.organization_id}/collaborators",
        IMAGE_TYPES,
        max_size=5 * 1024 * 1024,
    )
    # Dirección distinta por foto: con la misma, el navegador seguiría mostrando la anterior.
    profile.photo_url = f"/api/v1/collaborators/{profile.id}/photo?v={secrets.token_hex(4)}"
    profile.photo_storage_key = saved.key
    db.flush()
    _registrar(db, current_user, "collaborator.photo_updated", profile.id)
    return CollaboratorRead.model_validate(profile)


def download_collaborator_photo(db: Session, current_user: CurrentUser, profile_id: int):
    from fastapi.responses import FileResponse

    profile = Repository(db).get_by_id(CollaboratorProfile, profile_id)
    user = Repository(db).get_by_id(User, profile.user_id) if profile else None
    if not profile or not user or user.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Ficha de colaborador no encontrada")
    if not profile.photo_storage_key:
        raise HTTPException(status_code=404, detail="Archivo no encontrado")
    path = storage.resolve(profile.photo_storage_key)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Archivo no encontrado")
    return FileResponse(path)


def delete_collaborator(db: Session, current_user: CurrentUser, profile_id: int) -> dict[str, str]:
    profile = _ficha(db, current_user, profile_id)
    user_id = profile.user_id
    db.delete(profile)
    db.flush()
    _registrar(db, current_user, "collaborator.deleted", profile_id, user_id=user_id)
    return {"message": "Collaborator deleted"}
