"""Levantamiento de requisitos de un proyecto, por versiones.

    GET    /requirements/projects/{id}              versiones visibles   (equipo del proyecto o su cliente)
    POST   /requirements/projects/{id}/versions     abrir un borrador    (admin o colaborador del proyecto)
    PUT    /requirements/versions/{id}              resumen del borrador (admin o colaborador del proyecto)
    DELETE /requirements/versions/{id}              quitar un borrador   (admin)
    POST   /requirements/versions/{id}/send         enviar al cliente    (admin)
    POST   /requirements/versions/{id}/decision     aprobar u observar   (solo el cliente del proyecto)
    POST   /requirements/versions/{id}/items        añadir un requisito  (admin o colaborador del proyecto)
    PUT    /requirements/items/{id}                 corregirlo           (admin o colaborador del proyecto)
    DELETE /requirements/items/{id}                 quitarlo             (admin o colaborador del proyecto)

## Reglas

- El cliente no ve borradores (404) ni las notas internas (`source_note`).
- Solo se escribe en un borrador. Enviada, la versión queda fija (409): el
  cambio va en la siguiente, que nace como copia de la última.
- Un proyecto tiene como mucho una versión abierta (borrador o enviada).
- No se envía una versión vacía ni la de un proyecto sin cliente (409).
- Toda escritura bloquea antes la fila de la versión: enviar y escribir a la
  vez no puede dejar al cliente decidiendo sobre un texto que cambió.
- Lo ajeno (otro proyecto, otro cliente, otra organización) devuelve 404.
- La auditoría guarda qué pasó, sin copiar el texto de los requisitos.
"""

from __future__ import annotations

import json
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, get_current_user
from app.common.deps.database import get_db
from app.core import fases
from app.core.time_utils import utcnow
from app.db.models.acceptance_case import AcceptanceCase, AcceptanceCaseRequirement
from app.db.models.enums import RoleCode
from app.db.models.project import Project
from app.db.models.project_evidence import ProjectEvidence
from app.db.models.requirement_version import RequirementItem, RequirementVersion
from app.db.models.user import User
from app.common.acceso_proyecto import proyecto_visible
from app.modules.audit.services.audit_service import AuditService
from app.common.texto_sin_claves import sin_secretos
from app.modules.projects import etapas
from app.modules.requirements import approval

router = APIRouter(prefix="/requirements", tags=["requirements"])

_ADMINS = {RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value}
_COLAB = RoleCode.COLLABORATOR.value
_CLIENTE = RoleCode.CLIENT.value
_PREFIJO = {"funcional": "RF", "no_funcional": "RNF", "regla": "RN", "fuera": "FA"}

Tipo = Literal["funcional", "no_funcional", "regla", "fuera"]
Prioridad = Literal["imprescindible", "despues"]


class RequisitosResumenIn(BaseModel):
    summary: str | None = Field(default=None, max_length=4000)

    @field_validator("summary")
    @classmethod
    def _limpio(cls, v: str | None) -> str | None:
        return sin_secretos(v)


class _Textos(BaseModel):
    @field_validator("title", "detail", "source_note", check_fields=False)
    @classmethod
    def _limpio(cls, v: str | None) -> str | None:
        return sin_secretos(v)

    @field_validator("title", check_fields=False)
    @classmethod
    def _con_texto(cls, v: str | None) -> str:
        if v is None or len(v) < 3:
            raise ValueError("Escribe al menos 3 caracteres.")
        return v


class RequisitoIn(_Textos):
    kind: Tipo
    title: str = Field(max_length=200)
    detail: str | None = Field(default=None, max_length=4000)
    priority: Prioridad = "imprescindible"
    source_note: str | None = Field(default=None, max_length=500)


class RequisitoUpdate(_Textos):
    """Sin `kind`: el código lleva su prefijo y no debe cambiar de significado."""

    title: str | None = Field(default=None, max_length=200)
    detail: str | None = Field(default=None, max_length=4000)
    priority: Prioridad | None = None
    position: int | None = Field(default=None, ge=0, le=10000)
    source_note: str | None = Field(default=None, max_length=500)


class RequisitosDecisionIn(BaseModel):
    decision: Literal["aprobado", "observado"]
    note: str | None = Field(default=None, max_length=1000)

    @field_validator("note")
    @classmethod
    def _limpio(cls, v: str | None) -> str | None:
        return sin_secretos(v)


class RequisitoClienteOut(BaseModel):
    id: int
    code: str
    kind: str
    title: str
    detail: str | None
    priority: str
    position: int


class RequisitoEquipoOut(RequisitoClienteOut):
    source_note: str | None


class RequisitosVersionClienteOut(BaseModel):
    id: int
    number: int
    status: str
    summary: str | None
    client_note: str | None
    sent_at: datetime | None
    decided_at: datetime | None
    items: list[RequisitoClienteOut]


class RequisitosVersionEquipoOut(RequisitosVersionClienteOut):
    sent_by: int | None
    decided_by: int | None
    created_by: int | None
    created_at: datetime
    items: list[RequisitoEquipoOut]


class ApprovalOut(BaseModel):
    phase: str
    representative_assigned: bool
    status: approval.ApprovalStatus


class ApprovalConfigIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    phase: str | None
    representative_id: int | None


class CandidateOut(BaseModel):
    id: int
    name: str


class PhaseOptionOut(BaseModel):
    key: str
    label: str


class ApprovalConfigOut(ApprovalConfigIn):
    candidates: list[CandidateOut]
    phases: list[PhaseOptionOut]


class RequisitosClienteOut(BaseModel):
    project_id: int
    can_write: bool
    can_send: bool
    can_decide: bool
    approved_number: int | None
    approval: ApprovalOut | None = None
    versions: list[RequisitosVersionClienteOut]


class RequisitosEquipoOut(RequisitosClienteOut):
    versions: list[RequisitosVersionEquipoOut]


_NADA = HTTPException(status.HTTP_404_NOT_FOUND, "Versión de requisitos no encontrada")
_PROHIBIDO = HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")


def _equipo(user: CurrentUser) -> bool:
    return user.role in _ADMINS or user.role == _COLAB


def _solo_equipo(user: CurrentUser) -> None:
    if not _equipo(user):
        raise _PROHIBIDO


def _version(db: Session, user: CurrentUser, version_id: int) -> tuple[RequirementVersion, Project]:
    """La versión, con su fila bloqueada, si este usuario la puede ver."""
    project_id = db.scalar(
        select(RequirementVersion.project_id).where(
            RequirementVersion.id == version_id, RequirementVersion.organization_id == user.organization_id,
        )
    )
    if project_id is None:
        raise _NADA
    try:
        p = proyecto_visible(db, user, project_id)
    except HTTPException as exc:
        if exc.status_code == status.HTTP_404_NOT_FOUND:
            raise _NADA from None
        raise
    approval.lock_project(db, p)
    p = proyecto_visible(db, user, project_id)
    v = db.scalar(
        select(RequirementVersion)
        .where(RequirementVersion.id == version_id, RequirementVersion.organization_id == user.organization_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if v is None:
        raise _NADA
    if v.status == "borrador" and not _equipo(user):
        raise _NADA
    return v, p


def _cliente_decide(user: CurrentUser, p: Project) -> bool:
    return user.role == _CLIENTE and (
        p.requirement_approval_phase is None or user.id == p.requirement_approver_id
    )


def _borrador(v: RequirementVersion) -> None:
    if v.status != "borrador":
        raise HTTPException(status.HTTP_409_CONFLICT, "Esta versión ya se envió y no se edita. Crea la siguiente.")


def _item(db: Session, user: CurrentUser, item_id: int) -> tuple[RequirementItem, RequirementVersion, Project]:
    version_id = db.scalar(
        select(RequirementItem.version_id).where(
            RequirementItem.id == item_id, RequirementItem.organization_id == user.organization_id
        )
    )
    if version_id is None:
        raise _NADA
    v, p = _version(db, user, version_id)
    # Se relee con la versión ya bloqueada: otra petición pudo quitarlo entre medias.
    i = db.scalar(
        select(RequirementItem).where(RequirementItem.id == item_id).execution_options(populate_existing=True)
    )
    if i is None:
        raise _NADA
    return i, v, p


def _vista(db: Session, user: CurrentUser, p: Project) -> RequisitosClienteOut | RequisitosEquipoOut:
    equipo = _equipo(user)
    stmt = select(RequirementVersion).where(RequirementVersion.project_id == p.id)
    if not equipo:
        stmt = stmt.where(RequirementVersion.status != "borrador")
    versiones = db.scalars(stmt.order_by(RequirementVersion.number.desc())).all()
    por_version: dict[int, list[RequirementItem]] = {v.id: [] for v in versiones}
    if por_version:
        for i in db.scalars(
            select(RequirementItem).where(RequirementItem.version_id.in_(por_version))
            .order_by(RequirementItem.position, RequirementItem.id)
        ):
            por_version[i.version_id].append(i)
    aprobadas = [v.number for v in versiones if v.status == "aprobado"]
    modelo_v, modelo_i = (RequisitosVersionEquipoOut, RequisitoEquipoOut) if equipo else (RequisitosVersionClienteOut, RequisitoClienteOut)
    filas = []
    for v in versiones:
        datos = {c: getattr(v, c) for c in modelo_v.model_fields if c != "items"}
        datos["items"] = [modelo_i.model_validate(i, from_attributes=True) for i in por_version[v.id]]
        filas.append(modelo_v(**datos))
    phase = p.requirement_approval_phase
    estado = approval.approval_status(db, p, visible_only=not equipo) if phase is not None else None
    return (RequisitosEquipoOut if equipo else RequisitosClienteOut)(
        project_id=p.id,
        can_write=equipo,
        can_send=user.role in _ADMINS,
        can_decide=_cliente_decide(user, p),
        approved_number=max(aprobadas, default=None),
        approval=ApprovalOut(phase=phase, representative_assigned=estado != "unassigned", status=estado)
        if phase is not None and estado is not None else None,
        versions=filas,
    )


def _soltar_pruebas(db: Session, p: Project) -> None:
    """Quita de los casos y de las evidencias los códigos que ya no existen: ese número puede volver a usarse para otra cosa."""
    db.flush()
    vivos = (select(RequirementItem.code).join(RequirementVersion, RequirementVersion.id == RequirementItem.version_id)
             .where(RequirementVersion.project_id == p.id))
    db.execute(delete(AcceptanceCaseRequirement).where(
        AcceptanceCaseRequirement.case_id.in_(select(AcceptanceCase.id).where(AcceptanceCase.project_id == p.id)),
        AcceptanceCaseRequirement.requirement_code.not_in(vivos),
    ).execution_options(synchronize_session=False))
    db.execute(update(ProjectEvidence).where(
        ProjectEvidence.project_id == p.id, ProjectEvidence.requirement_code.not_in(vivos),
    ).values(requirement_code=None).execution_options(synchronize_session=False))


def _auditar(db: Session, user: CurrentUser, v: RequirementVersion, accion: str, extra: dict | None = None) -> None:
    """record() hace el commit: el cambio y su auditoría se guardan juntos."""
    datos = {"project_id": v.project_id, "number": v.number, "status": v.status, **(extra or {})}
    db.flush()
    AuditService(db).record(
        organization_id=v.organization_id, action=f"requirement_version.{accion}",
        entity_type="requirement_version", entity_id=str(v.id), user_id=user.id,
        metadata_json=json.dumps(datos, ensure_ascii=False),
    )


@router.get("/projects/{project_id}", response_model=RequisitosEquipoOut | RequisitosClienteOut)
def ver_requisitos(project_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    return _vista(db, user, proyecto_visible(db, user, project_id))


def _approval_config(db: Session, p: Project) -> ApprovalConfigOut:
    candidates = []
    if p.client_id is not None:
        candidates = [
            CandidateOut(id=user_id, name=name)
            for user_id, name in db.execute(approval.eligible_representatives(p).order_by(User.full_name, User.id))
        ]
    own_phases = etapas.filas(db, p.id)
    defaults = fases.ROTULOS[etapas.linea(db, p)]
    phases = [
        PhaseOptionOut(key=key, label=own_phases[key].label if key in own_phases else defaults[key][0])
        for key in fases.CLAVES
        if key not in own_phases or own_phases[key].enabled
    ][:-1]
    return ApprovalConfigOut(
        phase=p.requirement_approval_phase, representative_id=p.requirement_approver_id,
        candidates=candidates, phases=phases,
    )


@router.get("/projects/{project_id}/approval", response_model=ApprovalConfigOut)
def ver_aprobacion(project_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    p = proyecto_visible(db, user, project_id)
    if user.role not in _ADMINS:
        raise _PROHIBIDO
    return _approval_config(db, p)


@router.put("/projects/{project_id}/approval", response_model=ApprovalConfigOut)
def configurar_aprobacion(project_id: int, payload: ApprovalConfigIn,
                         user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    p = proyecto_visible(db, user, project_id)
    if user.role not in _ADMINS:
        raise _PROHIBIDO
    approval.lock_project(db, p)
    configuracion = _approval_config(db, p)
    if payload.phase is not None:
        if payload.phase not in {option.key for option in configuracion.phases}:
            raise HTTPException(422, "Elige una etapa activa con una etapa posterior.")
        if p.client_id is None:
            raise HTTPException(409, "Asigna un cliente antes de configurar la aprobación.")
    if payload.representative_id is not None:
        if payload.phase is None:
            raise HTTPException(422, "Elige primero la etapa que requiere aprobación.")
        if payload.representative_id not in {candidate.id for candidate in configuracion.candidates}:
            raise HTTPException(404, "No se encontró esa cuenta activa del cliente.")
    before = (p.requirement_approval_phase, p.requirement_approver_id)
    after = (payload.phase, payload.representative_id)
    if before == after:
        return configuracion
    p.requirement_approval_phase, p.requirement_approver_id = after
    if before[1] != after[1]:
        p.requirement_approver_since = utcnow() if after[1] is not None else None
    result = _approval_config(db, p)
    AuditService(db).record(
        p.organization_id, "requirement_approval.configured", "projects", str(p.id), user.id,
        metadata_json=json.dumps({"before": before, "after": after}),
    )
    return result


@router.post("/projects/{project_id}/versions", response_model=RequisitosEquipoOut, status_code=status.HTTP_201_CREATED)
def abrir_version(project_id: int, payload: RequisitosResumenIn, user: CurrentUser = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    p = proyecto_visible(db, user, project_id)
    _solo_equipo(user)
    approval.lock_project(db, p)
    ultima = db.scalar(
        select(RequirementVersion).where(RequirementVersion.project_id == p.id)
        .order_by(RequirementVersion.number.desc()).limit(1)
    )
    if ultima is not None and ultima.status in ("borrador", "enviado"):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya hay una versión abierta en este proyecto.")
    v = RequirementVersion(
        organization_id=p.organization_id, project_id=p.id, number=(ultima.number + 1) if ultima else 1,
        status="borrador", summary=payload.summary or (ultima.summary if ultima else None), created_by=user.id,
    )
    db.add(v)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya hay una versión abierta en este proyecto.") from None
    if ultima is not None:
        for i in db.scalars(select(RequirementItem).where(RequirementItem.version_id == ultima.id)).all():
            db.add(RequirementItem(
                organization_id=i.organization_id, version_id=v.id, code=i.code, kind=i.kind, title=i.title,
                detail=i.detail, priority=i.priority, position=i.position, source_note=i.source_note,
            ))
    _auditar(db, user, v, "created")
    return _vista(db, user, p)


@router.put("/versions/{version_id}", response_model=RequisitosEquipoOut)
def editar_resumen(version_id: int, payload: RequisitosResumenIn, user: CurrentUser = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    v, p = _version(db, user, version_id)
    _solo_equipo(user)
    _borrador(v)
    v.summary = payload.summary
    _auditar(db, user, v, "updated")
    return _vista(db, user, p)


@router.delete("/versions/{version_id}", response_model=RequisitosEquipoOut)
def quitar_borrador(version_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    """Devuelve la vista (no 204): el cliente HTTP del panel siempre espera JSON."""
    v, p = _version(db, user, version_id)
    if user.role not in _ADMINS:
        raise _PROHIBIDO
    _borrador(v)
    db.execute(delete(RequirementItem).where(RequirementItem.version_id == v.id))
    datos = RequirementVersion(id=v.id, organization_id=v.organization_id, project_id=v.project_id,
                               number=v.number, status=v.status)
    db.delete(v)
    _soltar_pruebas(db, p)
    _auditar(db, user, datos, "deleted")
    return _vista(db, user, p)


@router.post("/versions/{version_id}/send", response_model=RequisitosEquipoOut)
def enviar(version_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    v, p = _version(db, user, version_id)
    if user.role not in _ADMINS:
        raise _PROHIBIDO
    _borrador(v)
    if p.client_id is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "El proyecto no tiene cliente: asígnalo antes de enviar.")
    if not db.scalar(select(func.count(RequirementItem.id)).where(RequirementItem.version_id == v.id)):
        raise HTTPException(status.HTTP_409_CONFLICT, "Añade al menos un requisito antes de enviar.")
    v.status = "enviado"
    v.sent_at = utcnow()
    v.sent_by = user.id
    _auditar(db, user, v, "sent")
    return _vista(db, user, p)


@router.post("/versions/{version_id}/decision", response_model=RequisitosClienteOut)
def decidir(version_id: int, payload: RequisitosDecisionIn, user: CurrentUser = Depends(get_current_user),
            db: Session = Depends(get_db)):
    v, p = _version(db, user, version_id)
    if not _cliente_decide(user, p):
        message = (
            "Solo el representante designado aprueba u observa los requisitos."
            if p.requirement_approval_phase is not None else "Solo el cliente aprueba u observa los requisitos."
        )
        raise HTTPException(status.HTTP_403_FORBIDDEN, message)
    if v.status != "enviado":
        raise HTTPException(status.HTTP_409_CONFLICT, "Esta versión ya tiene respuesta.")
    if payload.decision == "observado" and len(payload.note or "") < 5:
        raise HTTPException(422, "Cuenta qué hay que cambiar (al menos 5 caracteres).")
    v.status = payload.decision
    v.client_note = payload.note
    v.decided_at = utcnow()
    v.decided_by = user.id
    _auditar(db, user, v, payload.decision)
    return _vista(db, user, p)


@router.post("/versions/{version_id}/items", response_model=RequisitosEquipoOut, status_code=status.HTTP_201_CREATED)
def crear_item(version_id: int, payload: RequisitoIn, user: CurrentUser = Depends(get_current_user),
               db: Session = Depends(get_db)):
    v, p = _version(db, user, version_id)
    _solo_equipo(user)
    _borrador(v)
    # El número sigue al mayor de TODO el proyecto: un código no cambia de
    # significado de una versión a otra.
    usados = db.scalars(
        select(RequirementItem.code)
        .join(RequirementVersion, RequirementVersion.id == RequirementItem.version_id)
        .where(RequirementVersion.project_id == p.id, RequirementItem.kind == payload.kind)
    ).all()
    numero = max((int(c.rsplit("-", 1)[1]) for c in usados), default=0) + 1
    ultima = db.scalar(select(func.max(RequirementItem.position)).where(RequirementItem.version_id == v.id))
    i = RequirementItem(
        organization_id=v.organization_id, version_id=v.id, code=f"{_PREFIJO[payload.kind]}-{numero:02d}",
        position=(ultima or 0) + 1, **payload.model_dump(),
    )
    db.add(i)
    _auditar(db, user, v, "item_created", {"code": i.code})
    return _vista(db, user, p)


@router.put("/items/{item_id}", response_model=RequisitosEquipoOut)
def editar_item(item_id: int, payload: RequisitoUpdate, user: CurrentUser = Depends(get_current_user),
                db: Session = Depends(get_db)):
    i, v, p = _item(db, user, item_id)
    _solo_equipo(user)
    _borrador(v)
    cambios = payload.model_dump(exclude_unset=True)
    for k in ("priority", "position"):
        if k in cambios and cambios[k] is None:
            del cambios[k]
    for k, valor in cambios.items():
        setattr(i, k, valor)
    _auditar(db, user, v, "item_updated", {"code": i.code, "fields": sorted(cambios)})
    return _vista(db, user, p)


@router.delete("/items/{item_id}", response_model=RequisitosEquipoOut)
def quitar_item(item_id: int, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    i, v, p = _item(db, user, item_id)
    _solo_equipo(user)
    _borrador(v)
    codigo = i.code
    db.delete(i)
    _soltar_pruebas(db, p)
    _auditar(db, user, v, "item_deleted", {"code": codigo})
    return _vista(db, user, p)
