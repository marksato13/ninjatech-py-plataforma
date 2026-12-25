"""Reglas de las evidencias: quién las ve, las añade, las cambia y las muestra al cliente."""

from __future__ import annotations

import json

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.acceso_proyecto import proyecto_visible
from app.db.models.enums import RoleCode
from app.db.models.project import Project
from app.db.models.project_evidence import ProjectEvidence
from app.db.models.requirement_version import RequirementItem, RequirementVersion
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.projects.schemas.evidence import (
    EvidenciaClienteOut,
    EvidenciaEquipoOut,
    EvidenciaIn,
    EvidenciasOut,
)

_ADMINS = {RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value}

_PROHIBIDO = HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")

_CAMPOS = ("kind", "title", "url", "tool", "requirement_code", "client_visible")


def _equipo(user: CurrentUser) -> bool:
    return user.role in _ADMINS or user.role == RoleCode.COLLABORATOR.value


def _puede(user: CurrentUser, ev: ProjectEvidence) -> bool:
    return user.role in _ADMINS or (_equipo(user) and ev.created_by == user.id and not ev.client_visible)


def _vista(db: Session, user: CurrentUser, p: Project) -> EvidenciasOut:
    equipo = _equipo(user)
    q = select(ProjectEvidence).where(ProjectEvidence.project_id == p.id).order_by(ProjectEvidence.id)
    if not equipo:
        q = q.where(ProjectEvidence.client_visible.is_(True))
    items: list[EvidenciaEquipoOut | EvidenciaClienteOut] = []
    if equipo:
        for ev in db.scalars(q):
            fila = EvidenciaEquipoOut.model_validate(ev)
            fila.can_edit = _puede(user, ev)
            items.append(fila)
    else:
        # El código de un requisito en borrador todavía no existe para el cliente.
        enviados = set(db.scalars(
            select(RequirementItem.code).join(RequirementVersion, RequirementVersion.id == RequirementItem.version_id)
            .where(RequirementVersion.project_id == p.id, RequirementVersion.status != "borrador")))
        for ev in db.scalars(q):
            salida = EvidenciaClienteOut.model_validate(ev)
            if salida.requirement_code not in enviados:
                salida.requirement_code = None
            items.append(salida)
    return EvidenciasOut(can_add=equipo, can_share=user.role in _ADMINS, items=items)


def _comprobar(db: Session, user: CurrentUser, p: Project, payload: EvidenciaIn) -> None:
    if payload.client_visible and user.role not in _ADMINS:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Solo un administrador la muestra al cliente.")
    if payload.requirement_code and db.scalar(
        select(RequirementItem.id).join(RequirementVersion, RequirementVersion.id == RequirementItem.version_id)
        .where(RequirementVersion.project_id == p.id, RequirementItem.code == payload.requirement_code).limit(1)
        .with_for_update(read=True, of=RequirementItem)
    ) is None:
        raise HTTPException(422, "Ese requisito no está en el proyecto.")


def _evidencia(db: Session, user: CurrentUser, project_id: int, ev_id: int) -> tuple[ProjectEvidence, Project]:
    p = proyecto_visible(db, user, project_id)
    if not _equipo(user):
        raise _PROHIBIDO
    ev = db.scalar(select(ProjectEvidence).where(ProjectEvidence.id == ev_id, ProjectEvidence.project_id == p.id)
                   .with_for_update().execution_options(populate_existing=True))
    if ev is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Evidencia no encontrada")
    if not _puede(user, ev):
        raise _PROHIBIDO
    return ev, p


def _auditar(db: Session, user: CurrentUser, p: Project, ev_id: int, accion: str, datos: dict) -> None:
    """record() hace el commit."""
    AuditService(db).record(user.organization_id, f"project_evidence.{accion}", "project_evidence", str(ev_id), user.id,
                            metadata_json=json.dumps({"project_id": p.id, **datos}, ensure_ascii=False))


def listar(db: Session, user: CurrentUser, project_id: int):
    return _vista(db, user, proyecto_visible(db, user, project_id))


def crear(db: Session, user: CurrentUser, project_id: int, payload: EvidenciaIn):
    p = proyecto_visible(db, user, project_id)
    if not _equipo(user):
        raise _PROHIBIDO
    _comprobar(db, user, p, payload)
    ev = ProjectEvidence(organization_id=p.organization_id, project_id=p.id, created_by=user.id, **payload.model_dump())
    db.add(ev)
    db.flush()
    salida = _vista(db, user, p)
    _auditar(db, user, p, ev.id, "created", {"kind": ev.kind, "client_visible": ev.client_visible})
    return salida


def editar(db: Session, user: CurrentUser, project_id: int, ev_id: int, payload: EvidenciaIn):
    ev, p = _evidencia(db, user, project_id, ev_id)
    _comprobar(db, user, p, payload)
    cambios = [c for c in _CAMPOS if getattr(ev, c) != getattr(payload, c)]
    for c in cambios:
        setattr(ev, c, getattr(payload, c))
    db.flush()
    salida = _vista(db, user, p)
    _auditar(db, user, p, ev.id, "updated", {"fields": cambios, "client_visible": ev.client_visible})
    return salida


def quitar(db: Session, user: CurrentUser, project_id: int, ev_id: int):
    ev, p = _evidencia(db, user, project_id, ev_id)
    datos = {"kind": ev.kind, "client_visible": ev.client_visible}
    db.delete(ev)
    db.flush()
    salida = _vista(db, user, p)
    _auditar(db, user, p, ev_id, "deleted", datos)
    return salida
