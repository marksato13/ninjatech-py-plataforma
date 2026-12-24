"""Alianzas de proyecto, con liquidaciones registradas en moneda menor."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.common.accesos import de_persona
from app.common.deps.auth import CurrentUser, get_current_user
from app.common.deps.database import get_db
from app.common.filtro_lineas import gestiona, solo_personas
from app.db.models.alliance import (
    AllianceAssignment,
    AllianceDelivery,
    AlliancePartner,
    AllianceProfitAgreement,
    AllianceSettlement,
)
from app.db.models.enums import RoleCode
from app.db.models.organization import Organization
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.user import User
from app.modules.alliances.profit import Agreement, calculate
from app.modules.audit.services.audit_service import AuditService
from app.modules.projects.services.members import lock_project
from app.common.acceso_proyecto import cargar_proyecto

router = APIRouter(prefix="/alliances", tags=["alliances"])
ADMINS = {RoleCode.ADMIN.value, RoleCode.SUPER_ADMIN.value}
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]


class PartnerInput(BaseModel):
    name: Name


class AssignmentInput(BaseModel):
    partner_id: int
    user_id: int


class DeliveryInput(BaseModel):
    assignment_id: int
    title: Label
    shared: bool = False


class SettlementInput(BaseModel):
    assignment_id: int
    concept: Label
    amount_minor: int = Field(gt=0, le=1_000_000_000)
    currency: Literal["PEN", "USD"]


def _missing():
    return HTTPException(404, "Alianza o proyecto fuera de alcance")


def _assignments(project):
    return select(AllianceAssignment).where(
        AllianceAssignment.organization_id == project.organization_id,
        AllianceAssignment.project_id == project.id,
    )


def _record(db, actor, entity, row):
    db.add(row)
    db.flush()
    AuditService(db).record(actor.organization_id, f"{entity}.created", entity, str(row.id), actor.id)
    return row.id


def _managed(db, actor, project_id):
    project, _ = cargar_proyecto(db, actor, project_id)
    if actor.role not in ADMINS or not gestiona(db, project):
        raise HTTPException(403, "Permiso de gestión requerido")
    locked = lock_project(db, project_id, actor.organization_id)
    if locked is None:
        raise _missing()
    return locked


def _has_finance_access(db, actor):
    access = de_persona(db, actor)
    return access.puede("projects.view_budget") and access.puede("projects.alliance_finances")


def _require_finance_access(db, actor):
    if not _has_finance_access(db, actor):
        raise HTTPException(403, "Se requiere acceso a finanzas de alianzas e importes")


def _managed_finances(db, actor, project_id):
    project = _managed(db, actor, project_id)
    _require_finance_access(db, actor)
    return project


def _assignment(db, project, assignment_id):
    row = db.scalar(_assignments(project).where(AllianceAssignment.id == assignment_id))
    if row is None:
        raise _missing()
    return row


@router.get("/projects")
def my_projects(with_counts: bool = False, actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    if actor.role != RoleCode.PARTNER:
        raise HTTPException(403, "Ruta de aliados externos")
    if with_counts:
        a, d = AllianceAssignment, AllianceDelivery
        own = a.user_id == actor.id
        authorized = select(a.project_id).where(
            a.organization_id == actor.organization_id, own
        ).correlate(None)
        # Incluye asignaciones sin entregas y cuenta una sola vez la entrega propia
        # aunque se haya compartido. Mantiene fuera del resumen toda liquidación.
        rows = db.execute(
            select(
                Project.id, Project.name,
                func.count(a.id.distinct()).filter(own).label("assignments_count"),
                func.count(d.id).filter(own).label("own_deliveries_count"),
                func.count(d.id).filter(a.user_id != actor.id, d.shared.is_(True))
                .label("shared_deliveries_count"),
            ).select_from(Project).join(a, a.project_id == Project.id)
            .outerjoin(d, and_(d.assignment_id == a.id, d.organization_id == actor.organization_id))
            .where(Project.organization_id == actor.organization_id,
                   Project.id.in_(authorized), a.organization_id == actor.organization_id)
            .group_by(Project.id, Project.name).order_by(Project.id)
        )
        return [dict(row) for row in rows.mappings()]
    items = db.execute(
        select(Project.id, Project.name).join(AllianceAssignment, AllianceAssignment.project_id == Project.id)
        .where(Project.organization_id == actor.organization_id,
               AllianceAssignment.organization_id == actor.organization_id, AllianceAssignment.user_id == actor.id)
        .distinct().order_by(Project.id)
    )
    return [{"id": pid, "name": name} for pid, name in items]


@router.get("/projects/{project_id}")
def project_view(project_id: int, actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    if actor.role == RoleCode.PARTNER:
        project = db.scalar(select(Project).where(Project.id == project_id,
                                                   Project.organization_id == actor.organization_id))
        if project is None:
            raise _missing()
    else:
        project, _ = cargar_proyecto(db, actor, project_id)
    manage = actor.role in ADMINS and gestiona(db, project)
    is_client = actor.role == RoleCode.CLIENT.value
    org = project.organization_id
    assignments = db.execute(
        _assignments(project).add_columns(AlliancePartner.name)
        .join(AlliancePartner, AlliancePartner.id == AllianceAssignment.partner_id)
        .where(AlliancePartner.organization_id == org)
        .order_by(AllianceAssignment.id)
    ).all()
    visible = [row for row, _ in assignments if manage or (not is_client and row.user_id == actor.id)]
    if not manage and not is_client and not visible:
        raise _missing()
    assigned_ids = [row.id for row, _ in assignments]
    own_ids = [row.id for row in visible]
    deliveries = db.scalars(select(AllianceDelivery).where(
        AllianceDelivery.organization_id == org, AllianceDelivery.assignment_id.in_(assigned_ids),
        AllianceDelivery.shared.is_(True) | AllianceDelivery.assignment_id.in_(own_ids),
    ).order_by(AllianceDelivery.id))
    # Los aliados y colaboradores asignados conservan solo sus propias liquidaciones.
    finances = (manage and _has_finance_access(db, actor)) if actor.role in ADMINS else bool(visible)
    settlements = [] if not finances else db.scalars(select(AllianceSettlement).where(
        AllianceSettlement.organization_id == org, AllianceSettlement.assignment_id.in_(own_ids),
    ).order_by(AllianceSettlement.id)).all()
    partners = db.scalars(select(AlliancePartner).where(
        AlliancePartner.organization_id == org).order_by(AlliancePartner.name)) if manage else []
    return {
        "can_manage": manage,
        "can_view_finances": finances,
        "partners": [{"id": p.id, "name": p.name} for p in partners],
        "assignments": [{"id": a.id, "partner_id": a.partner_id, "partner_name": name}
                        for a, name in assignments if not is_client and a.id in own_ids],
        "deliveries": [{"id": d.id, "title": d.title, "assignment_id": d.assignment_id, "shared": d.shared}
                       for d in deliveries],
        "settlements": [{"id": s.id, "concept": s.concept, "amount_minor": s.amount_minor,
                         "currency": s.currency, "assignment_id": s.assignment_id} for s in settlements],
    }


@router.post("/partners")
def create_partner(payload: PartnerInput, actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    if actor.role not in ADMINS:
        raise HTTPException(403, "Permiso de gestión requerido")
    db.scalar(select(Organization.id).where(Organization.id == actor.organization_id).with_for_update())
    existing = db.scalar(select(AlliancePartner.id).where(
        AlliancePartner.organization_id == actor.organization_id, AlliancePartner.name == payload.name))
    return {"id": existing if existing is not None else _record(db, actor, "alliance_partners",
            AlliancePartner(organization_id=actor.organization_id, name=payload.name))}


@router.post("/projects/{project_id}/assignments")
def create_assignment(project_id: int, payload: AssignmentInput,
                      actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    project = _managed(db, actor, project_id)
    partner = db.scalar(select(AlliancePartner.id).where(
        AlliancePartner.id == payload.partner_id, AlliancePartner.organization_id == project.organization_id))
    member = db.scalar(solo_personas(db, select(User.id).where(
        User.id == payload.user_id, User.organization_id == project.organization_id,
        User.is_active.is_(True),
        or_(User.role_code == RoleCode.PARTNER,
            (User.role_code == RoleCode.COLLABORATOR) & select(ProjectMember.id).where(
                ProjectMember.user_id == User.id, ProjectMember.project_id == project.id).exists()),
    ), User.id).limit(1))
    if partner is None or member is None:
        raise _missing()
    existing = db.scalar(_assignments(project).where(
        AllianceAssignment.partner_id == partner, AllianceAssignment.user_id == member))
    if existing is not None:
        return {"id": existing.id}
    return {"id": _record(db, actor, "alliance_assignments", AllianceAssignment(
        organization_id=project.organization_id, project_id=project.id, partner_id=partner, user_id=member))}


@router.post("/projects/{project_id}/deliveries")
def create_delivery(project_id: int, payload: DeliveryInput,
                    actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    project = _managed(db, actor, project_id)
    _assignment(db, project, payload.assignment_id)
    return {"id": _record(db, actor, "alliance_deliveries", AllianceDelivery(
        organization_id=project.organization_id, **payload.model_dump()))}


@router.post("/projects/{project_id}/settlements")
def create_settlement(project_id: int, payload: SettlementInput,
                      actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    project = _managed_finances(db, actor, project_id)
    _assignment(db, project, payload.assignment_id)
    existing = db.scalar(select(AllianceSettlement).where(
        AllianceSettlement.organization_id == project.organization_id,
        AllianceSettlement.assignment_id.in_(_assignments(project).with_only_columns(AllianceAssignment.id)),
        AllianceSettlement.concept == payload.concept))
    if existing is not None:
        if (existing.assignment_id, existing.amount_minor, existing.currency) != (
            payload.assignment_id, payload.amount_minor, payload.currency
        ):
            raise HTTPException(409, "Ya hay una liquidación distinta para este concepto")
        return {"id": existing.id}
    return {"id": _record(db, actor, "alliance_settlements", AllianceSettlement(
        organization_id=project.organization_id, **payload.model_dump()))}


def _profit_rows(project):
    return select(AllianceProfitAgreement).where(
        AllianceProfitAgreement.organization_id == project.organization_id,
        AllianceProfitAgreement.project_id == project.id,
    )


def _profit_view(row, partner_ids=None):
    result = {
        "id": row.id, "period": row.period, "version": row.version,
        "currency": row.terms["currency"], "rule": row.terms["rule"],
        "status": "confirmed" if row.snapshot is not None else "draft",
    }
    if partner_ids is None:
        preview = row.snapshot if row.snapshot is not None else calculate(Agreement.model_validate(row.terms))
        return {**result, "agreement": row.terms, **preview}
    allocations = [item for item in row.snapshot["allocations"] if item["partner_id"] in partner_ids]
    return {**result, "allocations": allocations} if allocations else None


@router.get("/projects/{project_id}/profit")
def profit_history(project_id: int, actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    if actor.role == RoleCode.PARTNER:
        project = db.scalar(select(Project).where(
            Project.organization_id == actor.organization_id, Project.id == project_id,
        ))
        if project is None:
            raise _missing()
        partner_ids = set(db.scalars(_assignments(project).with_only_columns(
            AllianceAssignment.partner_id,
        ).where(AllianceAssignment.user_id == actor.id)))
        if not partner_ids:
            raise _missing()
    elif actor.role in ADMINS:
        project, _ = cargar_proyecto(db, actor, project_id)
        if not gestiona(db, project):
            raise HTTPException(403, "Permiso de gestión requerido")
        _require_finance_access(db, actor)
        partner_ids = None
    else:
        raise HTTPException(403, "Ruta de administración o de aliados externos")
    query = _profit_rows(project).order_by(AllianceProfitAgreement.period.desc(),
                                           AllianceProfitAgreement.version.desc())
    if partner_ids is not None:
        query = query.where(AllianceProfitAgreement.snapshot.is_not(None))
    return [view for row in db.scalars(query) if (view := _profit_view(row, partner_ids)) is not None]


@router.post("/projects/{project_id}/profit/agreements")
def save_profit_agreement(project_id: int, payload: Agreement,
                          actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    project = _managed_finances(db, actor, project_id)
    partners = set(db.scalars(_assignments(project).with_only_columns(AllianceAssignment.partner_id)))
    if any(share.partner_id not in partners for share in payload.shares):
        raise _missing()
    versions = _profit_rows(project).where(AllianceProfitAgreement.period == payload.period)
    latest = db.scalar(versions.order_by(AllianceProfitAgreement.version.desc()).limit(1))
    terms = payload.model_dump()
    if latest is not None and latest.terms == terms:
        return _profit_view(latest)
    if latest is not None and latest.snapshot is not None:
        raise HTTPException(409, "El periodo ya tiene un reparto confirmado")
    row = AllianceProfitAgreement(
        organization_id=project.organization_id, project_id=project.id, period=payload.period,
        version=1 if latest is None else latest.version + 1, terms=terms,
    )
    _record(db, actor, "alliance_profit_agreements", row)
    return _profit_view(row)


@router.post("/projects/{project_id}/profit/{agreement_id}/confirm")
def confirm_profit(project_id: int, agreement_id: int,
                   actor: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    project = _managed_finances(db, actor, project_id)
    query = _profit_rows(project)
    row = db.scalar(query.where(AllianceProfitAgreement.id == agreement_id))
    if row is None:
        raise _missing()
    if row.snapshot is not None:
        return _profit_view(row)
    latest = db.scalar(query.where(AllianceProfitAgreement.period == row.period)
                       .order_by(AllianceProfitAgreement.version.desc()).limit(1))
    if latest.id != row.id:
        raise HTTPException(409, "La vista previa ya no es la versión vigente")
    agreement = Agreement.model_validate(row.terms)
    partners = set(db.scalars(_assignments(project).with_only_columns(AllianceAssignment.partner_id)))
    if any(share.partner_id not in partners for share in agreement.shares):
        raise HTTPException(409, "Cambió la asignación de aliados del acuerdo")
    references = {cost.reference.casefold() for cost in agreement.costs}
    confirmed = db.scalars(query.where(AllianceProfitAgreement.snapshot.is_not(None)))
    if any(references.intersection(cost["reference"].casefold() for cost in previous.terms["costs"])
           for previous in confirmed):
        raise HTTPException(409, "Un costo ya fue incluido en un reparto confirmado del proyecto")
    row.snapshot = calculate(agreement)
    AuditService(db).record(
        project.organization_id, "alliance_profit.confirmed", "alliance_profit_agreements",
        str(row.id), actor.id,
    )
    return _profit_view(row)
