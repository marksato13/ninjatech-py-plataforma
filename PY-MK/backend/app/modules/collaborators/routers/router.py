from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.common.filtro_lineas import limite
from app.common.storage import IMAGE_TYPES, storage
from app.db.models.collaborator_profile import CollaboratorProfile
from app.db.models.user import User
from app.db.models.enums import RoleCode, SkillStatus
from app.db.models.skill import Skill
from app.db.models.user_skill import UserSkill
from app.db.repositories.base import Repository
from app.modules.audit.services.audit_service import AuditService
from app.modules.collaborators.schemas import CollaboratorCreate, CollaboratorRead, CollaboratorUpdate

router = APIRouter(prefix="/collaborators", tags=["collaborators"])


@router.get("/", response_model=list[CollaboratorRead])
def list_collaborators(
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> list[CollaboratorRead]:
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


@router.post("/", response_model=CollaboratorRead, status_code=status.HTTP_201_CREATED)
def create_collaborator(
    payload: CollaboratorCreate,
    response: Response,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> CollaboratorRead:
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
        response.status_code = status.HTTP_200_OK
        return CollaboratorRead.model_validate(existing)
    profile = CollaboratorProfile(**payload.model_dump())
    db.add(profile)
    db.flush()
    AuditService(db).record(current_user.organization_id, "collaborator.created",
                            "collaborator_profiles", str(profile.id), current_user.id)
    return CollaboratorRead.model_validate(profile)


@router.patch("/{profile_id}", response_model=CollaboratorRead)
def update_collaborator(
    profile_id: int,
    payload: CollaboratorUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> CollaboratorRead:
    profile = Repository(db).get_by_id(CollaboratorProfile, profile_id)
    if not profile:
        raise HTTPException(status_code=404, detail="Ficha de colaborador no encontrada")
    user = Repository(db).get_by_id(User, profile.user_id)
    if not user or user.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Ficha de colaborador no encontrada")
    if current_user.role == RoleCode.COLLABORATOR.value and profile.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Solo puedes editar tu propia ficha")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(profile, field, value)
    db.commit()
    db.refresh(profile)
    return CollaboratorRead.model_validate(profile)


@router.post("/{profile_id}/photo", response_model=CollaboratorRead)
async def upload_collaborator_photo(
    profile_id: int,
    file: UploadFile = File(...),
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> CollaboratorRead:
    profile = Repository(db).get_by_id(CollaboratorProfile, profile_id)
    if not profile:
        raise HTTPException(status_code=404, detail="Ficha de colaborador no encontrada")
    user = Repository(db).get_by_id(User, profile.user_id)
    if not user or user.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Ficha de colaborador no encontrada")
    if current_user.role == RoleCode.COLLABORATOR.value and profile.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Solo puedes editar tu propia ficha")

    saved = await storage.save(
        file,
        f"organizations/{current_user.organization_id}/collaborators",
        IMAGE_TYPES,
        max_size=5 * 1024 * 1024,
    )
    profile.photo_url = f"/api/v1/collaborators/{profile.id}/photo"
    profile.photo_storage_key = saved.key
    db.commit()
    db.refresh(profile)
    return CollaboratorRead.model_validate(profile)

@router.get("/{profile_id}/photo")
def download_collaborator_photo(
    profile_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
):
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


@router.delete("/{profile_id}")
def delete_collaborator(
    profile_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    profile = Repository(db).get_by_id(CollaboratorProfile, profile_id)
    if not profile:
        raise HTTPException(status_code=404, detail="Ficha de colaborador no encontrada")
    user = Repository(db).get_by_id(User, profile.user_id)
    if not user or user.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Ficha de colaborador no encontrada")
    db.delete(profile)
    db.commit()
    return {"message": "Collaborator deleted"}
