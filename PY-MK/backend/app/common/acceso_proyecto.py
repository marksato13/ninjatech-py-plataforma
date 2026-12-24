"""Quién puede ver y gestionar un proyecto. Única puerta para seguimiento, requisitos,
pruebas de aceptación, evidencias y alianzas.
"""

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models.client_profile import ClientProfile
from app.db.models.enums import RoleCode
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.modules.auth.schemas import CurrentUser

_ADMINS = {RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value}


def cargar_proyecto(db: Session, user: CurrentUser, project_id: int) -> tuple[Project, bool]:
    """Devuelve (proyecto, puedeproyecto_gestionable). 404 si no le corresponde a quien pregunta."""
    p = db.get(Project, project_id)
    nada = HTTPException(status.HTTP_404_NOT_FOUND, "Proyecto no encontrado")
    if p is None or p.organization_id != user.organization_id:
        raise nada
    if user.role in _ADMINS:
        return p, True
    if user.role == RoleCode.COLLABORATOR.value:
        es_miembro = db.scalar(select(ProjectMember.id).where(
            ProjectMember.project_id == p.id, ProjectMember.user_id == user.id))
        if es_miembro is None:
            raise nada
        return p, True
    if user.role == RoleCode.CLIENT.value:
        perfil = db.scalar(select(ClientProfile).where(ClientProfile.user_id == user.id))
        if perfil is None or p.client_id != perfil.client_id:
            raise nada
        return p, False
    raise nada


def proyecto_gestionable(db: Session, user: CurrentUser, project_id: int) -> Project:
    p, puede = cargar_proyecto(db, user, project_id)
    if not puede:
        # Un cliente que intenta cambiar algo ve lo mismo que quien no existe.
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")
    return p


def proyecto_visible(db: Session, user: CurrentUser, project_id: int) -> Project:
    """El proyecto, si este usuario lo puede ver. Si no, 404 (no se confirma que exista)."""
    return cargar_proyecto(db, user, project_id)[0]
