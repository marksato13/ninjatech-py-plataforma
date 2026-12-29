"""Reglas de Sistemas del cliente: quién ve qué, qué se puede cambiar y qué queda en la auditoría."""

from __future__ import annotations

import json
from datetime import date, timedelta

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from app.db.models.maintenance import MaintenanceAgreement
from sqlalchemy.orm import Session

from app.core.time_utils import utcnow
from app.db.models.client import Client
from app.db.models.client_system import ClientSystem, ClientSystemEnvironment
from app.db.models.enums import RoleCode
from app.db.models.project import Project
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.client_systems.schemas import (
    EntornoClienteOut,
    EntornoEquipoOut,
    EntornoIn,
    EntornoUpdate,
    SistemaClienteOut,
    SistemaEquipoOut,
    SistemaIn,
    SistemaUpdate,
    texto_o_nada,
)
from app.modules.client_systems.visibles import consulta_visible

_ADMINS = {RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value}
AVISO_DIAS = 30
"""La plataforma avisa con este margen de garantía, dominio y certificado por vencer."""


# --------------------------------------------------------------------------
# Acceso
# --------------------------------------------------------------------------


def _nada() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Sistema no encontrado")


def _solo_admin(user: CurrentUser) -> None:
    if user.role not in _ADMINS:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")


def _sistema_visible(db: Session, user: CurrentUser, system_id: int) -> ClientSystem:
    s = db.scalar(consulta_visible(db, user).where(ClientSystem.id == system_id))
    if s is None:
        raise _nada()
    return s


def _sistema_gestionable(db: Session, user: CurrentUser, system_id: int) -> ClientSystem:
    _solo_admin(user)
    s = db.get(ClientSystem, system_id)
    if s is None or s.organization_id != user.organization_id:
        raise _nada()
    return s


def _entorno_gestionable(db: Session, user: CurrentUser, env_id: int) -> ClientSystemEnvironment:
    _solo_admin(user)
    e = db.get(ClientSystemEnvironment, env_id)
    if e is None or e.organization_id != user.organization_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entorno no encontrado")
    return e


def _cliente_de_la_org(db: Session, user: CurrentUser, client_id: int) -> Client:
    c = db.get(Client, client_id)
    if c is None or c.organization_id != user.organization_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cliente no encontrado")
    return c


def _validar_proyecto_origen(db: Session, user: CurrentUser, project_id: int | None, client_id: int) -> None:
    if project_id is None:
        return
    p = db.get(Project, project_id)
    if p is None or p.organization_id != user.organization_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Proyecto no encontrado")
    if p.client_id != client_id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "El proyecto de origen es de otro cliente.")


# --------------------------------------------------------------------------
# Vista
# --------------------------------------------------------------------------


def _por_vencer(fecha: date | None, hoy: date) -> bool:
    return fecha is not None and fecha <= hoy + timedelta(days=AVISO_DIAS)


def _entorno_out(e: ClientSystemEnvironment, hoy: date, equipo: bool):
    base = dict(
        id=e.id, kind=e.kind, url=e.url, hosting=e.hosting,
        domain_expires_at=e.domain_expires_at, certificate_expires_at=e.certificate_expires_at,
        expiring_soon=_por_vencer(e.domain_expires_at, hoy) or _por_vencer(e.certificate_expires_at, hoy),
    )
    if equipo:
        return EntornoEquipoOut(**base, secrets_location=e.secrets_location, visible_to_client=e.visible_to_client)
    return EntornoClienteOut(**base)


def _sistema_out(db: Session, s: ClientSystem, equipo: bool) -> SistemaEquipoOut | SistemaClienteOut:
    hoy = utcnow().date()
    entornos = [
        _entorno_out(e, hoy, equipo) for e in s.environments if equipo or e.visible_to_client
    ]
    base = dict(
        id=s.id, client_id=s.client_id, name=s.name, description=s.description, stack=s.stack,
        status=s.status, warranty_until=s.warranty_until, support_plan=s.support_plan,
        warranty_expiring=s.status != "retirado" and _por_vencer(s.warranty_until, hoy),
        environments=entornos,
    )
    if equipo:
        cliente = db.get(Client, s.client_id)
        return SistemaEquipoOut(**base, client_name=cliente.company_name if cliente else None,
                                repository_url=s.repository_url, methodology=s.methodology,
                                branch_flow=s.branch_flow, decision_url=s.decision_url, origin_project_id=s.origin_project_id)
    return SistemaClienteOut(**base)


def _es_equipo(user: CurrentUser) -> bool:
    return user.role != RoleCode.CLIENT.value


def _ficha(db: Session, user: CurrentUser, s: ClientSystem) -> dict:
    """Respuesta de detalle. Se serializa aquí, con el esquema del rol, para que
    lo interno no pueda colarse por un response_model compartido."""
    datos = _sistema_out(db, s, _es_equipo(user)).model_dump(mode="json")
    datos["can_manage"] = user.role in _ADMINS
    return datos


def _auditar(db: Session, user: CurrentUser, entidad: str, entidad_id: int, accion: str, datos: dict) -> None:
    AuditService(db).record(
        organization_id=user.organization_id, action=accion, entity_type=entidad,
        entity_id=str(entidad_id), user_id=user.id, metadata_json=json.dumps(datos, ensure_ascii=False, default=str),
    )


def _commit_o_409(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Ese sistema ya tiene un entorno de ese tipo.")


# --------------------------------------------------------------------------
# Operaciones
# --------------------------------------------------------------------------


def listar_sistemas(db: Session, user: CurrentUser, client_id: int | None) -> dict:
    q = consulta_visible(db, user)
    if client_id is not None:
        q = q.where(ClientSystem.client_id == client_id)
    sistemas = db.scalars(q.order_by(ClientSystem.name, ClientSystem.id)).all()
    equipo = _es_equipo(user)
    return {
        "can_manage": user.role in _ADMINS,
        "systems": [_sistema_out(db, s, equipo).model_dump(mode="json") for s in sistemas],
    }


def ver_sistema(db: Session, user: CurrentUser, system_id: int) -> dict:
    return _ficha(db, user, _sistema_visible(db, user, system_id))


def crear_sistema(db: Session, user: CurrentUser, payload: SistemaIn) -> dict:
    _solo_admin(user)
    _cliente_de_la_org(db, user, payload.client_id)
    _validar_proyecto_origen(db, user, payload.origin_project_id, payload.client_id)
    s = ClientSystem(
        organization_id=user.organization_id, client_id=payload.client_id, name=payload.name.strip(),
        description=texto_o_nada(payload.description), stack=texto_o_nada(payload.stack), repository_url=payload.repository_url,
        status=payload.status, warranty_until=payload.warranty_until, support_plan=payload.support_plan,
        methodology=payload.methodology, branch_flow=payload.branch_flow, decision_url=payload.decision_url,
        origin_project_id=payload.origin_project_id, created_by=user.id,
    )
    db.add(s)
    db.flush()
    _auditar(db, user, "client_system", s.id, "client_system.created",
             {"client_id": s.client_id, "name": s.name, "status": s.status})
    db.commit()
    db.refresh(s)
    return _ficha(db, user, s)


def editar_sistema(db: Session, user: CurrentUser, system_id: int, payload: SistemaUpdate) -> dict:
    s = _sistema_gestionable(db, user, system_id)
    cambios = payload.model_dump(exclude_unset=True)
    if "origin_project_id" in cambios:
        _validar_proyecto_origen(db, user, cambios["origin_project_id"], s.client_id)
    anterior = s.status
    for campo in ("name", "status", "support_plan"):
        if cambios.get(campo) is not None:
            setattr(s, campo, cambios[campo].strip() if campo == "name" else cambios[campo])
    for campo in ("description", "stack"):
        if campo in cambios:
            setattr(s, campo, texto_o_nada(cambios[campo]))
    for campo in ("repository_url", "methodology", "branch_flow", "decision_url", "warranty_until",
                  "origin_project_id"):
        if campo in cambios:
            setattr(s, campo, cambios[campo])
    db.flush()
    cambio_estado = s.status != anterior
    _auditar(db, user, "client_system", s.id,
             "client_system.status_updated" if cambio_estado else "client_system.updated",
             {"fields": sorted(cambios), "status": s.status, **({"from": anterior} if cambio_estado else {})})
    db.commit()
    db.refresh(s)
    return _ficha(db, user, s)


def quitar_sistema(db: Session, user: CurrentUser, system_id: int) -> dict:
    s = _sistema_gestionable(db, user, system_id)
    if db.scalar(select(MaintenanceAgreement.id).where(MaintenanceAgreement.organization_id == user.organization_id,
                                                        MaintenanceAgreement.system_id == system_id).limit(1)):
        raise HTTPException(409, "El sistema conserva acuerdos de mantenimiento. Márcalo como retirado.")
    if s.status != "en_construccion":
        raise HTTPException(status.HTTP_409_CONFLICT,
                            "Un sistema que llegó a producción no se quita: márcalo como retirado.")
    _auditar(db, user, "client_system", s.id, "client_system.deleted",
             {"client_id": s.client_id, "name": s.name, "environments": len(s.environments)})
    db.delete(s)
    db.commit()
    return {"deleted": system_id}


def crear_entorno(db: Session, user: CurrentUser, system_id: int, payload: EntornoIn) -> dict:
    s = _sistema_gestionable(db, user, system_id)
    e = ClientSystemEnvironment(
        organization_id=s.organization_id, system_id=s.id, kind=payload.kind, url=payload.url,
        hosting=texto_o_nada(payload.hosting), domain_expires_at=payload.domain_expires_at,
        certificate_expires_at=payload.certificate_expires_at, secrets_location=texto_o_nada(payload.secrets_location),
        visible_to_client=payload.visible_to_client,
    )
    db.add(e)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Ese sistema ya tiene un entorno de ese tipo.")
    # Sin secrets_location en la auditoría: basta con saber que cambió.
    _auditar(db, user, "client_system_environment", e.id, "client_system_environment.created",
             {"system_id": s.id, "kind": e.kind, "visible_to_client": e.visible_to_client})
    _commit_o_409(db)
    db.refresh(s)
    return _ficha(db, user, s)


def editar_entorno(db: Session, user: CurrentUser, env_id: int, payload: EntornoUpdate) -> dict:
    e = _entorno_gestionable(db, user, env_id)
    cambios = payload.model_dump(exclude_unset=True)
    if cambios.get("kind") is not None:
        e.kind = cambios["kind"]
    if cambios.get("visible_to_client") is not None:
        e.visible_to_client = cambios["visible_to_client"]
    for campo in ("url", "domain_expires_at", "certificate_expires_at"):
        if campo in cambios:
            setattr(e, campo, cambios[campo])
    for campo in ("hosting", "secrets_location"):
        if campo in cambios:
            setattr(e, campo, texto_o_nada(cambios[campo]))
    system_id = e.system_id
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Ese sistema ya tiene un entorno de ese tipo.")
    _auditar(db, user, "client_system_environment", e.id, "client_system_environment.updated",
             {"system_id": system_id, "kind": e.kind, "fields": sorted(cambios)})
    _commit_o_409(db)
    s = db.get(ClientSystem, system_id)
    db.refresh(s)
    return _ficha(db, user, s)


def quitar_entorno(db: Session, user: CurrentUser, env_id: int) -> dict:
    e = _entorno_gestionable(db, user, env_id)
    s = db.get(ClientSystem, e.system_id)
    _auditar(db, user, "client_system_environment", e.id, "client_system_environment.deleted",
             {"system_id": s.id, "kind": e.kind})
    db.delete(e)
    db.commit()
    db.refresh(s)
    return _ficha(db, user, s)
