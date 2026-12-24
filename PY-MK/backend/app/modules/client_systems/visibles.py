"""Qué sistemas puede leer cada usuario. Lo usan la ficha de sistemas y los despliegues."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models.client_profile import ClientProfile
from app.db.models.client_system import ClientSystem
from app.db.models.enums import RoleCode
from app.db.models.project_member import ProjectMember
from app.modules.auth.schemas import CurrentUser

_ADMINS = {RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value}


def cliente_del_usuario(db: Session, user: CurrentUser) -> int | None:
    perfil = db.scalar(select(ClientProfile).where(ClientProfile.user_id == user.id))
    return perfil.client_id if perfil else None


def proyectos_del_colaborador(db: Session, user: CurrentUser):
    return select(ProjectMember.project_id).where(ProjectMember.user_id == user.id)


def consulta_visible(db: Session, user: CurrentUser):
    """SELECT de los sistemas que este usuario puede leer. Nunca sale de su organización."""
    q = select(ClientSystem).where(ClientSystem.organization_id == user.organization_id)
    if user.role in _ADMINS:
        return q
    if user.role == RoleCode.COLLABORATOR.value:
        return q.where(ClientSystem.origin_project_id.in_(proyectos_del_colaborador(db, user)))
    if user.role == RoleCode.CLIENT.value:
        cliente = cliente_del_usuario(db, user)
        if cliente is None:
            return q.where(False)
        return q.where(ClientSystem.client_id == cliente)
    return q.where(False)
