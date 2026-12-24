"""Evidencias de un proyecto: un enlace por paso, con la herramienta usada.

    GET    /projects/{id}/evidence              equipo del proyecto; su cliente, solo las que se le muestran
    POST   /projects/{id}/evidence              equipo del proyecto
    PUT    /projects/{id}/evidence/{ev_id}      quien la añadió o un admin
    DELETE /projects/{id}/evidence/{ev_id}      quien la añadió o un admin

Mostrarla al cliente, y cambiar o quitar una ya mostrada, es de los admins.
"""

from __future__ import annotations

import json
import re
from typing import Annotated, Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.db.models.project import Project
from app.db.models.project_evidence import ProjectEvidence
from app.db.models.requirement_version import RequirementItem, RequirementVersion
from app.common.acceso_proyecto import proyecto_visible
from app.modules.audit.services.audit_service import AuditService
from app.common.texto_sin_claves import sin_secretos

router = APIRouter(prefix="/projects", tags=["projects"])

_ADMINS = {RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value}
_PROHIBIDO = HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")
_CAMPOS = ("kind", "title", "url", "tool", "requirement_code", "client_visible")
# Un enlace compartido puede traer su clave en los parámetros: solo se admite el que señala una pantalla.
_PARAMETROS = {"node-id"}

Tipo = Literal["levantamiento", "requisitos", "prototipo", "diseno", "codigo", "pruebas", "despliegue", "entrega"]


class EvidenciaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Tipo
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=160)]
    url: str = Field(max_length=500)
    tool: Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)] | None = None
    requirement_code: Annotated[str, StringConstraints(strip_whitespace=True, max_length=20)] | None = None
    client_visible: bool = False

    @field_validator("title", "tool", "requirement_code")
    @classmethod
    def _limpio(cls, v: str | None) -> str | None:
        return sin_secretos(v)

    @field_validator("url")
    @classmethod
    def _url(cls, v: str) -> str:
        v = sin_secretos(v) or ""
        try:
            p = urlsplit(v)
            parametros = parse_qsl(p.query, keep_blank_values=True)
            p.port
        except ValueError:
            raise ValueError("La dirección no es válida") from None
        if p.scheme != "https" or not p.hostname or re.search(r"[\s\x00-\x1f]", v):
            raise ValueError("La dirección debe empezar por https://")
        if p.username is not None or p.password is not None or any(k not in _PARAMETROS for k, _ in parametros):
            raise ValueError("Quita de la dirección el usuario y lo que va después de «?»")
        if not re.fullmatch(r"[\w-]{0,80}", p.fragment):
            raise ValueError("Quita de la dirección lo que va después de «#»")
        return urlunsplit((p.scheme, p.netloc, p.path, urlencode(parametros), p.fragment))


class EvidenciaClienteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    kind: Tipo
    title: str
    url: str
    tool: str | None
    requirement_code: str | None


class EvidenciaEquipoOut(EvidenciaClienteOut):
    client_visible: bool
    can_edit: bool = False


class EvidenciasOut(BaseModel):
    can_add: bool
    can_share: bool
    items: list[EvidenciaEquipoOut | EvidenciaClienteOut]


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


@router.get("/{project_id}/evidence", response_model=EvidenciasOut)
def listar(project_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return _vista(db, user, proyecto_visible(db, user, project_id))


@router.post("/{project_id}/evidence", response_model=EvidenciasOut, status_code=status.HTTP_201_CREATED)
def crear(project_id: int, payload: EvidenciaIn, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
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


@router.put("/{project_id}/evidence/{ev_id}", response_model=EvidenciasOut)
def editar(project_id: int, ev_id: int, payload: EvidenciaIn, user: CurrentUser = Depends(get_current_user),
           db: Session = Depends(get_db)):
    ev, p = _evidencia(db, user, project_id, ev_id)
    _comprobar(db, user, p, payload)
    cambios = [c for c in _CAMPOS if getattr(ev, c) != getattr(payload, c)]
    for c in cambios:
        setattr(ev, c, getattr(payload, c))
    db.flush()
    salida = _vista(db, user, p)
    _auditar(db, user, p, ev.id, "updated", {"fields": cambios, "client_visible": ev.client_visible})
    return salida


@router.delete("/{project_id}/evidence/{ev_id}", response_model=EvidenciasOut)
def quitar(project_id: int, ev_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    """Devuelve la vista (no 204). Solo quita el enlace."""
    ev, p = _evidencia(db, user, project_id, ev_id)
    datos = {"kind": ev.kind, "client_visible": ev.client_visible}
    db.delete(ev)
    db.flush()
    salida = _vista(db, user, p)
    _auditar(db, user, p, ev_id, "deleted", datos)
    return salida
