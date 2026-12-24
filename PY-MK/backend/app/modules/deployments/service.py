"""Reglas del registro de despliegues: quién ve qué, qué exige producción y qué se publica al cliente."""

from __future__ import annotations

import json

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.time_utils import utcnow
from app.db.models.client_system import ClientSystem, ClientSystemEnvironment
from app.db.models.client_system_deployment import ClientSystemDeployment
from app.db.models.enums import RoleCode
from app.db.models.project import Project
from app.db.models.project_tracking import ProjectUpdate
from app.db.models.user import User
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.client_systems.visibles import consulta_visible
from app.modules.deployments.schemas import (
    DespliegueClienteOut,
    DespliegueEquipoOut,
    DespliegueIn,
    DespliegueUpdate,
)

_ADMINS = {RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value}
_VISIBLES_AL_CLIENTE = ("ok", "revertido")
"""Lo que llegó a producción. Un intento fallido no cambió nada que el cliente use."""


# --------------------------------------------------------------------------
# Acceso
# --------------------------------------------------------------------------


def _es_cliente(user: CurrentUser) -> bool:
    return user.role == RoleCode.CLIENT.value


def _puede_registrar(user: CurrentUser) -> None:
    if user.role not in _ADMINS and user.role != RoleCode.COLLABORATOR.value:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")


def _puede_editar(user: CurrentUser, d: ClientSystemDeployment) -> bool:
    return user.role in _ADMINS or (user.role == RoleCode.COLLABORATOR.value and d.deployed_by == user.id)


def _consulta(db: Session, user: CurrentUser):
    """Despliegues que este usuario puede leer: los de los sistemas que ve, en su organización."""
    sistemas = consulta_visible(db, user).with_only_columns(ClientSystem.id)
    q = select(ClientSystemDeployment).where(
        ClientSystemDeployment.organization_id == user.organization_id,
        ClientSystemDeployment.system_id.in_(sistemas),
    )
    if _es_cliente(user):
        q = q.where(ClientSystemDeployment.environment_kind == "prod",
                    ClientSystemDeployment.result.in_(_VISIBLES_AL_CLIENTE))
    return q


def _visible(db: Session, user: CurrentUser, deployment_id: int) -> ClientSystemDeployment:
    d = db.scalar(_consulta(db, user).where(ClientSystemDeployment.id == deployment_id))
    if d is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Despliegue no encontrado")
    return d


def _sistema_visible(db: Session, user: CurrentUser, system_id: int) -> ClientSystem:
    s = db.scalar(consulta_visible(db, user).where(ClientSystem.id == system_id))
    if s is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Sistema no encontrado")
    return s


def _entorno_del_sistema(db: Session, user: CurrentUser, s: ClientSystem, env_id: int) -> ClientSystemEnvironment:
    e = db.get(ClientSystemEnvironment, env_id)
    if e is None or e.organization_id != user.organization_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entorno no encontrado")
    if e.system_id != s.id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Ese entorno es de otro sistema.")
    return e


def _proyecto(db: Session, user: CurrentUser, s: ClientSystem, project_id: int | None) -> int | None:
    """El proyecto explícito o, si no hay, el de origen del sistema."""
    if project_id is None:
        return s.origin_project_id
    p = db.get(Project, project_id)
    if p is None or p.organization_id != user.organization_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Proyecto no encontrado")
    if p.client_id != s.client_id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "El proyecto es de otro cliente.")
    return p.id


# --------------------------------------------------------------------------
# Reglas
# --------------------------------------------------------------------------


def _exigir_checklist(d: ClientSystemDeployment) -> None:
    if d.environment_kind == "prod" and d.result == "ok":
        faltan = [n for n, ok in (("respaldo", d.backup_done), ("prueba de humo", d.smoke_test_passed)) if not ok]
        if faltan:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"Un despliegue correcto a producción exige marcar: {' y '.join(faltan)}.",
            )


def _publicar(db: Session, user: CurrentUser, d: ClientSystemDeployment, entorno: ClientSystemEnvironment | None) -> None:
    """Un ok a prod deja "Versión X publicada" en la bitácora del proyecto. Una sola vez."""
    if d.environment_kind != "prod" or d.result != "ok" or d.project_id is None or d.published_update_id:
        return
    u = ProjectUpdate(
        organization_id=d.organization_id, project_id=d.project_id, author_user_id=user.id, kind="update",
        title=f"Versión {d.version} publicada"[:160], body=d.summary,
        link_url=entorno.url if entorno is not None and entorno.visible_to_client else None,
        visible_to_client=True,
    )
    db.add(u)
    db.flush()
    d.published_update_id = u.id


def _auditar(db: Session, user: CurrentUser, d: ClientSystemDeployment, accion: str, extra: dict | None = None) -> None:
    datos = {"system_id": d.system_id, "environment_kind": d.environment_kind, "version": d.version,
             "result": d.result, **(extra or {})}
    AuditService(db).record(
        organization_id=user.organization_id, action=accion, entity_type="client_system_deployment",
        entity_id=str(d.id), user_id=user.id, metadata_json=json.dumps(datos, ensure_ascii=False, default=str),
    )


# --------------------------------------------------------------------------
# Vista
# --------------------------------------------------------------------------


def _out(db: Session, user: CurrentUser, d: ClientSystemDeployment) -> dict:
    s = db.get(ClientSystem, d.system_id)
    base = dict(id=d.id, system_id=d.system_id, system_name=s.name if s else "", environment_kind=d.environment_kind,
                version=d.version, summary=d.summary, deployed_at=d.deployed_at, result=d.result)
    if _es_cliente(user):
        return DespliegueClienteOut(**base).model_dump(mode="json")
    autor = db.get(User, d.deployed_by) if d.deployed_by else None
    return DespliegueEquipoOut(
        **base, environment_id=d.environment_id, deployed_by=d.deployed_by,
        deployed_by_name=(autor.full_name or autor.email) if autor else None,
        backup_done=d.backup_done, smoke_test_passed=d.smoke_test_passed,
        rollback_plan_written=d.rollback_plan_written, rollback_plan=d.rollback_plan,
        project_id=d.project_id, published_update_id=d.published_update_id, can_edit=_puede_editar(user, d),
    ).model_dump(mode="json")


# --------------------------------------------------------------------------
# Operaciones
# --------------------------------------------------------------------------


def listar_despliegues(db: Session, user: CurrentUser, system_id: int | None, environment_id: int | None, project_id: int | None) -> dict:
    q = _consulta(db, user)
    if system_id is not None:
        q = q.where(ClientSystemDeployment.system_id == system_id)
    if environment_id is not None:
        q = q.where(ClientSystemDeployment.environment_id == environment_id)
    if project_id is not None:
        q = q.where(ClientSystemDeployment.project_id == project_id)
    filas = db.scalars(q.order_by(ClientSystemDeployment.deployed_at.desc(), ClientSystemDeployment.id.desc())).all()
    return {
        "can_register": user.role in _ADMINS or user.role == RoleCode.COLLABORATOR.value,
        "deployments": [_out(db, user, d) for d in filas],
    }


def ver_despliegue(db: Session, user: CurrentUser, deployment_id: int) -> dict:
    return _out(db, user, _visible(db, user, deployment_id))


def registrar_despliegue(db: Session, user: CurrentUser, payload: DespliegueIn) -> dict:
    _puede_registrar(user)
    s = _sistema_visible(db, user, payload.system_id)
    e = _entorno_del_sistema(db, user, s, payload.environment_id)
    d = ClientSystemDeployment(
        organization_id=user.organization_id, system_id=s.id, environment_id=e.id, environment_kind=e.kind,
        version=payload.version, summary=payload.summary.strip(), deployed_by=user.id,
        deployed_at=payload.deployed_at or utcnow(), backup_done=payload.backup_done,
        smoke_test_passed=payload.smoke_test_passed, rollback_plan_written=payload.rollback_plan_written,
        rollback_plan=(payload.rollback_plan or "").strip() or None, result=payload.result,
        project_id=_proyecto(db, user, s, payload.project_id),
    )
    _exigir_checklist(d)
    db.add(d)
    db.flush()
    _publicar(db, user, d, e)
    _auditar(db, user, d, "client_system_deployment.created",
             {"published_update_id": d.published_update_id})
    db.commit()
    db.refresh(d)
    return _out(db, user, d)


def editar_despliegue(db: Session, user: CurrentUser, deployment_id: int, payload: DespliegueUpdate) -> dict:
    _puede_registrar(user)
    d = _visible(db, user, deployment_id)
    if not _puede_editar(user, d):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Solo quien lo registró o un administrador lo corrige.")
    cambios = payload.model_dump(exclude_unset=True)
    anterior = d.result
    for campo in ("version", "result", "backup_done", "smoke_test_passed", "rollback_plan_written", "deployed_at"):
        if cambios.get(campo) is not None:
            setattr(d, campo, cambios[campo])
    if cambios.get("summary") is not None:
        d.summary = cambios["summary"].strip()
    if "rollback_plan" in cambios:
        d.rollback_plan = (cambios["rollback_plan"] or "").strip() or None
    _exigir_checklist(d)
    entorno = db.get(ClientSystemEnvironment, d.environment_id) if d.environment_id else None
    _publicar(db, user, d, entorno)
    db.flush()
    cambio = d.result != anterior
    _auditar(db, user, d, "client_system_deployment.result_updated" if cambio else "client_system_deployment.updated",
             {"fields": sorted(cambios), **({"from": anterior} if cambio else {})})
    db.commit()
    db.refresh(d)
    return _out(db, user, d)


def quitar_despliegue(db: Session, user: CurrentUser, deployment_id: int) -> dict:
    if user.role not in _ADMINS:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")
    d = _visible(db, user, deployment_id)
    _auditar(db, user, d, "client_system_deployment.deleted")
    db.delete(d)
    db.commit()
    return {"deleted": deployment_id}
