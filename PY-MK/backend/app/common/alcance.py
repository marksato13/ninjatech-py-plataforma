"""Alcance: qué clientes y equipos puede ver cada usuario.

Un solo sitio para la regla. `require_roles` dice qué puede HACER un rol; esto
dice sobre QUÉ clientes. Nunca sale de la organización del usuario.

    super_admin, admin   todos los clientes de su organización
    collaborator         los clientes con los que tiene trabajo asignado
    client               su empresa
"""

from __future__ import annotations

from sqlalchemy import Select, or_, select
from sqlalchemy.orm import Session

from app.db.models.audit import Audit, AuditProgramItem
from app.db.models.client import Client
from app.db.models.client_profile import ClientProfile
from app.db.models.client_site import ClientSite
from app.db.models.device import Device
from app.db.models.enums import RoleCode
from app.db.models.integration import Integration
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.security_review import SecurityReview
from app.db.models.support_ticket import SupportTicket
from app.db.models.work_order import WorkOrder

_ADMINS = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)


def trabajo_por_cliente(user_id: int) -> dict[str, Select]:
    """Qué trabajo da acceso a un cliente: por cada motivo, los ids de cliente."""
    return {
        "proyecto": select(Project.client_id)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .where(ProjectMember.user_id == user_id, Project.client_id.is_not(None)),
        "orden": select(WorkOrder.client_id).where(WorkOrder.assigned_to == user_id),
        "ticket": select(SupportTicket.client_id).where(SupportTicket.assigned_to == user_id),
        "revision": select(SecurityReview.client_id).where(SecurityReview.reviewer_user_id == user_id),
        # Auditor líder del encargo o, desde 26-P2, con pruebas asignadas en su programa.
        "auditoria": select(Audit.client_id).where(or_(
            Audit.lead_auditor_id == user_id,
            Audit.id.in_(select(AuditProgramItem.audit_id).where(AuditProgramItem.assigned_to == user_id)),
        )),
    }


def clientes_visibles(user) -> Select:
    """SELECT de los ids de cliente que puede ver. Para usar con `in_()`."""
    q = select(Client.id).where(Client.organization_id == user.organization_id)
    if user.role in _ADMINS:
        return q
    if user.role == RoleCode.COLLABORATOR.value:
        return q.where(or_(*(Client.id.in_(s) for s in trabajo_por_cliente(user.id).values())))
    return q.where(Client.id.in_(select(ClientProfile.client_id).where(ClientProfile.user_id == user.id)))


def ve_cliente(db: Session, user, client_id: int | None) -> bool:
    if client_id is None:
        return False
    return db.scalar(clientes_visibles(user).where(Client.id == client_id)) is not None


def limitar(stmt: Select, user, columna) -> Select:
    """Añade el filtro por cliente a una consulta que ya filtra por organización.

    A los admins no les cambia nada: siguen viendo también lo que no tiene cliente.
    """
    if user.role in _ADMINS:
        return stmt
    return stmt.where(columna.in_(clientes_visibles(user)))


def condicion_equipos(user):
    """Condición sobre `Device`, con Integration y ClientSite ya unidas por outer join."""
    propios = Device.organization_id == user.organization_id
    if user.role in _ADMINS:
        return propios
    visibles = clientes_visibles(user)
    return propios & or_(Integration.client_id.in_(visibles), ClientSite.client_id.in_(visibles))


def ve_equipo(db: Session, user, device_id: int) -> bool:
    return db.scalar(
        select(Device.id)
        .outerjoin(Integration, Device.integration_id == Integration.id)
        .outerjoin(ClientSite, Device.site_id == ClientSite.id)
        .where(Device.id == device_id, condicion_equipos(user))
    ) is not None


def ve_integracion(db: Session, user, integration_id: int) -> bool:
    q = select(Integration.id).where(
        Integration.id == integration_id, Integration.organization_id == user.organization_id)
    if user.role not in _ADMINS:
        q = q.where(Integration.client_id.in_(clientes_visibles(user)))
    return db.scalar(q) is not None


def ve_sede(db: Session, user, site_id: int) -> bool:
    return db.scalar(select(ClientSite.id).where(
        ClientSite.id == site_id, ClientSite.client_id.in_(clientes_visibles(user)))) is not None
