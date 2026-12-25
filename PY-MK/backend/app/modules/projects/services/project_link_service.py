"""Reglas de las relaciones entre proyectos: se guardan en un sentido y se leen en los dos."""

from __future__ import annotations

import json

from fastapi import HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models.project import Project
from app.db.models.project_link import ProjectLink
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.projects.schemas.link import RelacionIn, RelacionOut

# tipo: (leído desde el origen, leído desde el destino)
TIPOS: dict[str, tuple[str, str]] = {
    "migration": ("Migración de", "Se migra con"),
    "depends_on": ("Depende de", "Lo necesita"),
    "continues": ("Continuación de", "Continúa en"),
    "part_of": ("Parte de", "Incluye"),
    "maintains": ("Mantenimiento de", "Lo mantiene"),
    "related": ("Relacionado con", "Relacionado con"),
}


def _proyecto(db: Session, user: CurrentUser, project_id: int) -> Project:
    p = db.scalar(select(Project).where(Project.id == project_id, Project.organization_id == user.organization_id))
    if p is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Proyecto no encontrado")
    return p


def _salida(x: ProjectLink, desde: int, otro: Project) -> RelacionOut:
    sale = x.from_project_id == desde
    return RelacionOut(
        id=x.id, kind=x.kind, label=TIPOS[x.kind][0 if sale else 1], outgoing=sale, project_id=otro.id,
        project_name=otro.name, project_status=otro.status.value, note=x.note)


def listar(db: Session, user: CurrentUser, project_id: int):
    p = _proyecto(db, user, project_id)
    filas = db.scalars(select(ProjectLink).where(
        ProjectLink.organization_id == user.organization_id,
        or_(ProjectLink.from_project_id == p.id, ProjectLink.to_project_id == p.id)).order_by(ProjectLink.id)).all()
    otros = {o.id: o for o in db.scalars(select(Project).where(
        Project.organization_id == user.organization_id,
        Project.id.in_({x.to_project_id if x.from_project_id == p.id else x.from_project_id for x in filas})))}
    pares = ((x, otros.get(x.to_project_id if x.from_project_id == p.id else x.from_project_id)) for x in filas)
    return [_salida(x, p.id, o) for x, o in pares if o is not None]


def crear(db: Session, user: CurrentUser, project_id: int, payload: RelacionIn):
    p = _proyecto(db, user, project_id)
    if payload.to_project_id == p.id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Elige otro proyecto")
    otro = _proyecto(db, user, payload.to_project_id)
    # A respecto de B y B respecto de A con el mismo tipo se contradicen (o se repiten).
    inversa = db.scalar(select(ProjectLink.id).where(
        ProjectLink.from_project_id == otro.id, ProjectLink.to_project_id == p.id, ProjectLink.kind == payload.kind))
    if inversa is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya existe esa relación en el otro sentido")
    x = ProjectLink(organization_id=user.organization_id, from_project_id=p.id, to_project_id=otro.id,
                    kind=payload.kind, note=payload.note or None, created_by=user.id)
    db.add(x)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Esa relación ya existe") from None
    salida = _salida(x, p.id, otro)
    AuditService(db).record(
        user.organization_id, "project.link_created", "projects", str(p.id), user.id,
        metadata_json=json.dumps({"to": otro.id, "kind": x.kind}))
    return salida


def quitar(db: Session, user: CurrentUser, project_id: int, link_id: int):
    p = _proyecto(db, user, project_id)
    x = db.scalar(select(ProjectLink).where(
        ProjectLink.id == link_id, ProjectLink.organization_id == user.organization_id,
        or_(ProjectLink.from_project_id == p.id, ProjectLink.to_project_id == p.id)))
    if x is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Relación no encontrada")
    datos = {"from": x.from_project_id, "to": x.to_project_id, "kind": x.kind}
    db.delete(x)
    AuditService(db).record(
        user.organization_id, "project.link_deleted", "projects", str(p.id), user.id, metadata_json=json.dumps(datos))
