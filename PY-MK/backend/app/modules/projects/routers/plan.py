"""El plan de un proyecto: de la plantilla a los pasos concretos y su cierre.

    GET    /projects/{id}/plan                          plan aprobado, borrador y siguiente acción   (equipo)
    POST   /projects/{id}/plan/draft                    abrir borrador: de una plantilla o del aprobado (admins)
    PUT    /projects/{id}/plan/draft                    cambiar el borrador; se envía completo       (admins)
    DELETE /projects/{id}/plan/draft                    quitar el borrador                           (admins)
    POST   /projects/{id}/plan/draft/approve            aprobar; sustituye al anterior               (admins)
    PUT    /projects/{id}/plan/steps/{paso}/assignment  responsable y fecha                          (admins)
    POST   /projects/{id}/plan/steps/{paso}/status      avanzar, bloquear, cerrar, omitir o reabrir

Con plan aprobado, la fase del proyecto es la del primer paso obligatorio abierto. Es la
única regla: el cambio manual de fase se rechaza. El cliente no ve el plan.
"""

from __future__ import annotations

import json
from datetime import date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.core import fases
from app.core.time_utils import utcnow
from app.db.models.doc_type import DocType
from app.db.models.enums import RoleCode
from app.db.models.project import Project
from app.db.models.project_doc import ProjectDoc
from app.db.models.project_member import ProjectMember
from app.db.models.project_plan import ProjectPlan, ProjectPlanStep
from app.db.models.project_tracking import ProjectUpdate
from app.db.models.user import User
from app.db.models.workflow_template import WorkflowTemplateStep, WorkflowTemplateVersion
from app.modules.audit.services.audit_service import AuditService
from app.modules.projects import etapas
from app.modules.requirements import approval
from app.modules.docs.plantillas import TIPOS_COMERCIALES

router = APIRouter(prefix="/projects", tags=["project-plan"])

_ADMINS = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
_ADMIN = require_roles(*_ADMINS)
_EQUIPO = require_roles(*_ADMINS, RoleCode.COLLABORATOR.value)
CERRADOS = ("done", "skipped")
_CONTENIDO = ("title", "phase", "required", "closure_rule", "evidence")
_AVANCE = ("owner_user_id", "due_at", "status", "blocked_reason", "exception_reason", "note", "evidence_doc_id",
           "evidence_ref", "closed_by", "closed_at")


def _texto(minimo: int, maximo: int):
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=minimo, max_length=maximo)]


class PasoIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # El paso del borrador que se conserva; vacío, uno nuevo.
    id: int | None = None
    title: _texto(3, 200)
    phase: str
    required: bool = True
    closure_rule: _texto(5, 300)
    evidence: _texto(0, 300) | None = None

    @field_validator("phase")
    @classmethod
    def _fase(cls, v: str) -> str:
        if not fases.es_valida(v):
            raise ValueError("Fase desconocida")
        return v


class BorradorIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    edit_version: int
    formality_level: Literal["basica", "media", "alta"]
    steps: list[PasoIn] = Field(max_length=80)

    @model_validator(mode="after")
    def _pasos(self):
        ids = [p.id for p in self.steps if p.id is not None]
        if len(set(ids)) != len(ids):
            raise ValueError("Hay un paso repetido")
        orden = [fases.indice(p.phase) for p in self.steps]
        if orden != sorted(orden):
            raise ValueError("Los pasos deben seguir el orden de las fases")
        return self


class AprobarIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    edit_version: int


class AbrirIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    template_version_id: int | None = None


class AsignarIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    owner_user_id: int | None = None
    due_at: date | None = None


class EstadoIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["pending", "in_progress", "blocked", "done", "skipped"]
    # Por qué se bloquea, se omite o se reabre.
    reason: _texto(3, 500) | None = None
    note: _texto(3, 500) | None = None
    evidence_doc_id: int | None = None


class PasoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    position: int
    title: str
    phase: str
    required: bool
    closure_rule: str
    evidence: str | None
    owner_user_id: int | None
    owner_name: str | None = None
    due_at: date | None
    status: str
    blocked_reason: str | None
    approval_blocked: bool = False
    exception_reason: str | None
    note: str | None
    evidence_doc_id: int | None
    evidence_title: str | None = None
    evidence_ref: str | None
    closed_at: datetime | None


class PlanOut(BaseModel):
    id: int
    revision: int
    formality_level: str
    edit_version: int
    status: str
    template_version_id: int | None
    approved_at: datetime | None
    steps: list[PasoOut]


class AccionOut(BaseModel):
    step_id: int
    title: str
    phase: str
    status: str
    owner_name: str | None
    due_at: date | None
    overdue: bool
    blocked_reason: str | None
    closure_rule: str
    # Qué falta para poder avanzar: responsable, fecha o evidencia.
    missing: list[Literal["owner", "due", "evidence"]]


class VistaOut(BaseModel):
    can_manage: bool
    phase: str
    approved: PlanOut | None
    draft: PlanOut | None
    next_action: AccionOut | None
    # Pasos obligatorios del plan aprobado.
    required_total: int
    required_closed: int


def _proyecto(db: Session, user: CurrentUser, project_id: int, bloquear: bool = False) -> Project:
    q = select(Project).where(Project.id == project_id, Project.organization_id == user.organization_id)
    if user.role == RoleCode.COLLABORATOR.value:
        q = q.where(Project.id.in_(select(ProjectMember.project_id).where(ProjectMember.user_id == user.id)))
    if bloquear:
        # Todo cambio del plan pasa por aquí: se hacen de uno en uno por proyecto.
        q = q.with_for_update(of=Project).execution_options(populate_existing=True)
    p = db.scalar(q)
    if p is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Proyecto no encontrado")
    return p


def _plan(db: Session, p: Project, estado: str) -> ProjectPlan | None:
    return db.scalar(select(ProjectPlan).where(ProjectPlan.project_id == p.id, ProjectPlan.status == estado)
                     .execution_options(populate_existing=True))


def plan_aprobado(db: Session, project_id: int) -> int | None:
    return db.scalar(select(ProjectPlan.id).where(ProjectPlan.project_id == project_id, ProjectPlan.status == "approved"))


def _pasos(db: Session, plan: ProjectPlan) -> list[ProjectPlanStep]:
    return list(db.scalars(select(ProjectPlanStep).where(ProjectPlanStep.plan_id == plan.id)
                           .order_by(ProjectPlanStep.position, ProjectPlanStep.id)
                           .execution_options(populate_existing=True)))


def _exige_documento(plan: ProjectPlan, paso: ProjectPlanStep) -> bool:
    return plan.formality_level != "basica" and paso.required


def _referencia(doc: ProjectDoc) -> str | None:
    enlaces = (u for u in (doc.github_url, doc.file_url) if u and u.startswith(("https://", "http://")))
    return doc.file_key or next(enlaces, None)


def _plan_out(db: Session, plan: ProjectPlan | None, admin: bool) -> PlanOut | None:
    if plan is None:
        return None
    pasos = [PasoOut.model_validate(s) for s in _pasos(db, plan)]
    nombres = dict(db.execute(select(User.id, User.full_name).where(User.id.in_({s.owner_user_id for s in pasos}))).all())
    docs = {d: (titulo, tipo) for d, titulo, tipo in db.execute(
        select(ProjectDoc.id, ProjectDoc.title, DocType.name).join(DocType, DocType.id == ProjectDoc.doc_type_id)
        .where(ProjectDoc.id.in_({s.evidence_doc_id for s in pasos})))}
    for s in pasos:
        titulo, tipo = docs.get(s.evidence_doc_id, (None, None))
        s.owner_name, s.evidence_title = nombres.get(s.owner_user_id), titulo
        if not admin and tipo in TIPOS_COMERCIALES:
            # Pudo volverse comercial después de cerrar el paso.
            s.evidence_doc_id = s.evidence_title = s.evidence_ref = None
    campos = [c for c in PlanOut.model_fields if c != "steps"]
    return PlanOut(**{c: getattr(plan, c) for c in campos}, steps=pasos)


def _vista(db: Session, user: CurrentUser, p: Project) -> VistaOut:
    admin = user.role in _ADMINS
    aprobado = _plan(db, p, "approved")
    salida = _plan_out(db, aprobado, admin)
    accion = None
    obligatorios = [s for s in salida.steps if s.required] if salida else []
    abierto = next((s for s in salida.steps if s.status not in CERRADOS), None) if salida else None
    estado_aprobacion = approval.approval_status(db, p) if salida else None
    if salida and estado_aprobacion in ("unassigned", "pending"):
        abiertos = [s for s in obligatorios if s.status not in CERRADOS]
        previos = [s for s in abiertos if not approval.beyond_gate(p, s.phase)]
        tiene_pasos_posteriores = any(approval.beyond_gate(p, s.phase) for s in abiertos)
        paso_antes_del_avance = previos[0] if len(previos) == 1 and tiene_pasos_posteriores else None
        motivo = approval.SIN_REPRESENTANTE if estado_aprobacion == "unassigned" else approval.BLOQUEO
        for s in salida.steps:
            if s.status not in CERRADOS and (approval.beyond_gate(p, s.phase) or s is paso_antes_del_avance):
                s.approval_blocked = True
                s.blocked_reason = motivo
    if abierto:
        falta = [n for n, hay in (("owner", abierto.owner_user_id), ("due", abierto.due_at)) if not hay]
        if salida.formality_level != "basica" and abierto.required:
            falta.append("evidence")
        accion = AccionOut(
            step_id=abierto.id, title=abierto.title, phase=abierto.phase, status=abierto.status,
            owner_name=abierto.owner_name, due_at=abierto.due_at,
            overdue=abierto.due_at is not None and abierto.due_at < utcnow().date(),
            blocked_reason=abierto.blocked_reason, closure_rule=abierto.closure_rule, missing=falta)
    return VistaOut(
        can_manage=admin, phase=p.phase, approved=salida, draft=_plan_out(db, _plan(db, p, "draft"), admin) if admin else None,
        next_action=accion, required_total=len(obligatorios),
        required_closed=sum(1 for s in obligatorios if s.status in CERRADOS))


def _auditar(db: Session, user: CurrentUser, p: Project, accion: str, **datos) -> VistaOut:
    """record() hace el commit: el cambio y su auditoría se guardan juntos. La respuesta se arma antes."""
    db.flush()
    salida = _vista(db, user, p)
    for corte in (500, 250, 50):
        # La columna de auditoría guarda 1000 caracteres; el texto completo queda en el paso.
        texto = json.dumps({"project_id": p.id, **{k: v[:corte] if isinstance(v, str) else v for k, v in datos.items()}},
                           ensure_ascii=False)
        if len(texto) <= 1000:
            break
    AuditService(db).record(user.organization_id, f"project_plan.{accion}", "project_plans", str(p.id), user.id,
                            metadata_json=texto)
    return salida


def _fase_del_plan(pasos: list[ProjectPlanStep], *, paso_id: int | None = None, estado: str | None = None) -> str:
    abierto = next((
        s for s in pasos
        if s.required and (estado if s.id == paso_id else s.status) not in CERRADOS
    ), None)
    return abierto.phase if abierto else pasos[-1].phase


def _ajustar_fase(db: Session, user: CurrentUser, p: Project, plan: ProjectPlan) -> None:
    db.flush()
    fase = _fase_del_plan(_pasos(db, plan))
    if fase == p.phase:
        return
    approval.ensure_phase_advance(db, p, fase)
    avanza = fases.indice(fase) > fases.indice(p.phase)
    p.phase = fase
    if avanza:
        db.add(ProjectUpdate(
            organization_id=p.organization_id, project_id=p.id, author_user_id=user.id, kind="phase_change", phase=fase,
            title=f"Pasamos a: {etapas.rotulo(db, p, fase)}", visible_to_client=True))


def _borrador(db: Session, p: Project, edit_version: int | None = None) -> ProjectPlan:
    plan = _plan(db, p, "draft")
    if plan is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No hay borrador")
    if edit_version is not None and edit_version != plan.edit_version:
        raise HTTPException(status.HTTP_409_CONFLICT, "El borrador cambió: vuelve a abrirlo")
    return plan


def _paso(db: Session, p: Project, paso_id: int) -> tuple[ProjectPlan, ProjectPlanStep]:
    plan = _plan(db, p, "approved")
    paso = next((s for s in _pasos(db, plan) if s.id == paso_id), None) if plan else None
    if paso is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Paso no encontrado")
    return plan, paso


@router.get("/{project_id}/plan", response_model=VistaOut)
def ver(project_id: int, user: CurrentUser = Depends(_EQUIPO), db: Session = Depends(get_db)):
    return _vista(db, user, _proyecto(db, user, project_id))


@router.post("/{project_id}/plan/draft", response_model=VistaOut, status_code=status.HTTP_201_CREATED)
def abrir(project_id: int, payload: AbrirIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    p = _proyecto(db, user, project_id, bloquear=True)
    if _plan(db, p, "draft"):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya hay un borrador del plan")
    aprobado = _plan(db, p, "approved")
    revision = (db.scalar(select(func.max(ProjectPlan.revision)).where(ProjectPlan.project_id == p.id)) or 0) + 1
    plan = ProjectPlan(organization_id=p.organization_id, project_id=p.id, revision=revision, status="draft",
                       formality_level="basica", created_by=user.id)
    if aprobado:
        if payload.template_version_id is not None:
            raise HTTPException(status.HTTP_409_CONFLICT, "El proyecto ya tiene plan: la revisión parte de él")
        plan.formality_level, plan.template_version_id = aprobado.formality_level, aprobado.template_version_id
        origen = [(s, {"template_step_id": s.template_step_id, "origin_step_id": s.id}) for s in _pasos(db, aprobado)]
    elif payload.template_version_id is not None:
        v = db.scalar(select(WorkflowTemplateVersion).where(
            WorkflowTemplateVersion.id == payload.template_version_id,
            WorkflowTemplateVersion.organization_id == user.organization_id).with_for_update(read=True))
        if v is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Plantilla no encontrada")
        if v.status != "published":
            raise HTTPException(status.HTTP_409_CONFLICT, "Esa versión no está publicada")
        if v.service_id is not None and v.service_id != p.service_id:
            raise HTTPException(status.HTTP_409_CONFLICT, "Esa plantilla es de otro servicio")
        plan.formality_level, plan.template_version_id = v.formality, v.id
        origen = [(s, {"template_step_id": s.id}) for s in db.scalars(
            select(WorkflowTemplateStep).where(WorkflowTemplateStep.template_version_id == v.id)
            .order_by(WorkflowTemplateStep.position, WorkflowTemplateStep.id))]
    else:
        origen = []
    db.add(plan)
    db.flush()
    db.add_all([ProjectPlanStep(organization_id=p.organization_id, plan_id=plan.id, position=n, status="pending",
                                **{c: getattr(s, c) for c in _CONTENIDO}, **enlace)
                for n, (s, enlace) in enumerate(origen, 1)])
    return _auditar(db, user, p, "draft_opened", revision=revision, template_version_id=plan.template_version_id)


@router.put("/{project_id}/plan/draft", response_model=VistaOut)
def editar(project_id: int, payload: BorradorIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    p = _proyecto(db, user, project_id, bloquear=True)
    plan = _borrador(db, p, payload.edit_version)
    hay = {s.id: s for s in _pasos(db, plan)}
    if not {s.id for s in payload.steps if s.id is not None} <= set(hay):
        raise HTTPException(status.HTTP_409_CONFLICT, "El borrador cambió: vuelve a abrirlo")
    plan.formality_level = payload.formality_level
    plan.edit_version += 1
    for n, dato in enumerate(payload.steps, 1):
        paso = hay.pop(dato.id) if dato.id is not None else ProjectPlanStep(
            organization_id=p.organization_id, plan_id=plan.id, status="pending")
        paso.position = n
        for c in _CONTENIDO:
            setattr(paso, c, getattr(dato, c))
        db.add(paso)
    for sobra in hay.values():
        db.delete(sobra)
    return _auditar(db, user, p, "draft_updated", revision=plan.revision, steps=len(payload.steps))


@router.delete("/{project_id}/plan/draft", response_model=VistaOut)
def quitar(project_id: int, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    p = _proyecto(db, user, project_id, bloquear=True)
    plan = _borrador(db, p)
    revision = plan.revision
    db.execute(delete(ProjectPlanStep).where(ProjectPlanStep.plan_id == plan.id))
    db.delete(plan)
    return _auditar(db, user, p, "draft_deleted", revision=revision)


@router.post("/{project_id}/plan/draft/approve", response_model=VistaOut)
def aprobar(project_id: int, payload: AprobarIn, user: CurrentUser = Depends(_ADMIN), db: Session = Depends(get_db)):
    p = _proyecto(db, user, project_id, bloquear=True)
    plan = _borrador(db, p, payload.edit_version)
    pasos = _pasos(db, plan)
    if not any(s.required for s in pasos):
        raise HTTPException(status.HTTP_409_CONFLICT, "Añade al menos un paso obligatorio antes de aprobar")
    anterior = _plan(db, p, "approved")
    viejos = {s.id: s for s in _pasos(db, anterior)} if anterior else {}
    por_origen = {s.origin_step_id: s for s in pasos if s.origin_step_id in viejos}
    for viejo in viejos.values():
        paso = por_origen.get(viejo.id)
        if viejo.status in CERRADOS and (paso is None or any(getattr(paso, c) != getattr(viejo, c) for c in _CONTENIDO)):
            raise HTTPException(status.HTTP_409_CONFLICT, f"«{viejo.title}» ya está cerrado: no se quita ni se cambia")
        if viejo.status == "done" and _exige_documento(plan, paso) and not viejo.evidence_ref:
            raise HTTPException(status.HTTP_409_CONFLICT, f"«{viejo.title}» se cerró sin documento: reábrelo y ciérralo con evidencia")
        if paso is not None:
            # El avance se toma ahora: pudo cambiar desde que se abrió el borrador. Si el paso
            # pide otra cosa, empieza de nuevo y solo conserva responsable y fecha.
            otro = any(getattr(paso, c) != getattr(viejo, c) for c in ("title", "closure_rule", "evidence"))
            for c in ("owner_user_id", "due_at") if otro else _AVANCE:
                setattr(paso, c, getattr(viejo, c))
    if anterior:
        anterior.status = "superseded"
        db.flush()
    plan.status, plan.approved_by, plan.approved_at = "approved", user.id, utcnow()
    _ajustar_fase(db, user, p, plan)
    return _auditar(db, user, p, "approved", revision=plan.revision, phase=p.phase)


@router.put("/{project_id}/plan/steps/{paso_id}/assignment", response_model=VistaOut)
def asignar(project_id: int, paso_id: int, payload: AsignarIn, user: CurrentUser = Depends(_ADMIN),
            db: Session = Depends(get_db)):
    p = _proyecto(db, user, project_id, bloquear=True)
    _, paso = _paso(db, p, paso_id)
    if paso.status in CERRADOS:
        raise HTTPException(status.HTTP_409_CONFLICT, "El paso está cerrado")
    if payload.owner_user_id is not None and payload.owner_user_id != paso.owner_user_id:
        quien = db.scalar(select(User.id).join(ProjectMember, ProjectMember.user_id == User.id).where(
            User.id == payload.owner_user_id, User.organization_id == user.organization_id, User.is_active.is_(True),
            ProjectMember.project_id == p.id))
        if quien is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Esa persona no está en el equipo del proyecto")
    paso.owner_user_id, paso.due_at = payload.owner_user_id, payload.due_at
    return _auditar(db, user, p, "step_assigned", step_id=paso.id, owner_user_id=paso.owner_user_id,
                    due_at=paso.due_at.isoformat() if paso.due_at else None)


@router.post("/{project_id}/plan/steps/{paso_id}/status", response_model=VistaOut)
def cambiar_estado(project_id: int, paso_id: int, payload: EstadoIn, user: CurrentUser = Depends(_EQUIPO),
                   db: Session = Depends(get_db)):
    p = _proyecto(db, user, project_id, bloquear=True)
    plan, paso = _paso(db, p, paso_id)
    admin, antes, ahora = user.role in _ADMINS, paso.status, payload.status
    reabre = antes in CERRADOS
    if not admin and (paso.owner_user_id != user.id or reabre or ahora == "skipped"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Solo su responsable avanza el paso; omitir o reabrir es del administrador")
    if reabre and ahora in CERRADOS:
        raise HTTPException(status.HTTP_409_CONFLICT, "El paso ya está cerrado: reábrelo antes")
    if (reabre or ahora in ("blocked", "skipped")) and not payload.reason:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Escribe el motivo")
    if ahora in ("in_progress", "done", "skipped") and approval.beyond_gate(p, paso.phase):
        approval.ensure_approved(db, p)
    if p.requirement_approval_phase is not None and paso.required:
        fase_propuesta = _fase_del_plan(_pasos(db, plan), paso_id=paso.id, estado=ahora)
        approval.ensure_phase_advance(db, p, fase_propuesta)
    if ahora == "done":
        doc = ref = None
        if payload.evidence_doc_id is not None:
            doc = db.scalar(select(ProjectDoc).where(
                ProjectDoc.id == payload.evidence_doc_id, ProjectDoc.project_id == p.id, ProjectDoc.enabled.is_(True)))
            if doc is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Documento no encontrado en este proyecto")
            if db.scalar(select(DocType.name).where(DocType.id == doc.doc_type_id)) in TIPOS_COMERCIALES:
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Un documento comercial no sirve de evidencia: el equipo no lo ve")
            ref = _referencia(doc)
        if _exige_documento(plan, paso) and not ref:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Para cerrar este paso elige un documento con archivo o enlace")
        if doc is None and not payload.note:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Elige un documento o escribe qué se entregó")
        paso.evidence_doc_id = doc.id if doc else None
        paso.evidence_ref = ref
    else:
        paso.evidence_doc_id = paso.evidence_ref = None
    paso.status = ahora
    paso.note = payload.note
    paso.blocked_reason = payload.reason if ahora == "blocked" else None
    paso.exception_reason = payload.reason if ahora == "skipped" else None
    cierra = ahora in CERRADOS
    paso.closed_by, paso.closed_at = (user.id, utcnow()) if cierra else (None, None)
    _ajustar_fase(db, user, p, plan)
    return _auditar(db, user, p, "step_status", step_id=paso.id, before=antes, after=ahora, reason=payload.reason,
                    evidence_doc_id=paso.evidence_doc_id, evidence_ref=paso.evidence_ref, phase=p.phase)
