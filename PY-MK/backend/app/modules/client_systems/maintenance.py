"""35-P-07. Acuerdos mensuales y primera respuesta del equipo en hora de Lima."""
from datetime import date, datetime, timedelta
from typing import Annotated, Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictBool, model_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.modulos_persona import exigir_destino, permite_destino
from app.core.time_utils import utcnow
from app.db.models.client_system import ClientSystem
from app.db.models.maintenance import MaintenanceAgreement as Agreement
from app.db.models.project import Project
from app.db.models.project_task import ProjectTask
from app.db.models.support_ticket import SupportTicket as Ticket, SupportTicketEvent as Event
from app.db.models.time_entry import TimeEntry
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.client_systems.sla_clock import response_due
from app.modules.client_systems.visibles import consulta_visible
from app.modules.support_tickets.services.ticket_service import EVENTO_EQUIPO

Hours = Annotated[int, Field(strict=True, ge=1, le=744)]
STALE = "El acuerdo cambió. Actualiza la ficha y vuelve a revisar las condiciones."
OFFSET = timedelta(hours=5)


class Policy(BaseModel):
    model_config = ConfigDict(extra="forbid")

    plan: Literal["esencial", "operativo", "dedicado"]
    included_hours: Hours
    critical: Hours
    high: Hours
    medium: Hours
    low: Hours
    include_warranty: StrictBool
    include_changes: StrictBool
    overage: Literal["approve", "reschedule"]
    holidays: list[date] = Field(max_length=60)

    @model_validator(mode="after")
    def validate_terms(self):
        if not self.critical <= self.high <= self.medium <= self.low:
            raise ValueError("El plazo debe ser menor o igual para una prioridad más urgente")
        if len(self.holidays) != len(set(self.holidays)):
            raise ValueError("No repitas los días sin atención")
        return self


class AgreementWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=0, strict=True)
    policy: Policy


def _activity(db: Session, system: ClientSystem, start: datetime, end: datetime):
    # Dos agregaciones independientes evitan multiplicar las horas si hay varios mensajes.
    org = system.organization_id
    hours = (select(ProjectTask.ticket_id, func.sum(TimeEntry.minutes).label("used"))
             .select_from(TimeEntry).join(ProjectTask, ProjectTask.id == TimeEntry.task_id)
             .join(Project, Project.id == ProjectTask.project_id)
             .where(TimeEntry.organization_id == org, ProjectTask.organization_id == org,
                    Project.organization_id == org, Project.client_id == system.client_id,
                    TimeEntry.project_id == ProjectTask.project_id,
                    TimeEntry.work_date >= start.date(), TimeEntry.work_date < end.date(),
                    ProjectTask.ticket_id.is_not(None))
             .group_by(ProjectTask.ticket_id).subquery())
    first = (select(func.min(Event.created_at)).where(
        Event.ticket_id == Ticket.id, Event.event_type == EVENTO_EQUIPO,
        Event.created_at >= Ticket.opened_at).correlate(Ticket).scalar_subquery())
    return db.execute(select(Ticket, hours.c.used, first)
                      .outerjoin(hours, Ticket.id == hours.c.ticket_id)
                      .where(Ticket.organization_id == org, Ticket.client_id == system.client_id,
                             Ticket.system_id == system.id, Ticket.opened_at < end,
                             (Ticket.opened_at >= start) | hours.c.used.is_not(None))
                      .order_by(Ticket.opened_at.desc(), Ticket.id.desc()))


def _report(db, system, month, agreement, can_edit):
    start = datetime.fromisoformat(month + "-01") + OFFSET
    end = (start + timedelta(days=32)).replace(day=1)
    policy = Policy.model_validate(agreement.policy) if agreement else None
    rows = []
    used = excluded = 0
    now = utcnow()
    for ticket, minutes, first in _activity(db, system, start, end):
        warranty = bool(ticket.kind == "incidencia" and system.warranty_until
                        and (ticket.opened_at - OFFSET).date() <= system.warranty_until)
        counted = bool(policy and (not warranty or policy.include_warranty)
                       and (ticket.kind != "cambio" or policy.include_changes))
        minutes = minutes or 0
        due = None
        if counted:
            used += minutes
        else:
            excluded += minutes
        if not policy:
            sla = "unconfigured"
        elif ticket.opened_at < start:
            sla = "previous"
        elif not counted:
            sla = "excluded"
        else:
            due = response_due(ticket.opened_at, getattr(policy, ticket.priority.value), set(policy.holidays))
            sla = "late" if (first or now) > due else ("on_time" if first else "pending")
        rows.append(dict(id=ticket.id, title=ticket.title, priority=ticket.priority, kind=ticket.kind,
                         warranty=warranty, counted=counted, minutes=minutes, sla=sla,
                         opened_at=ticket.opened_at, first_response_at=first, due_at=due))
    capacity = policy.included_hours * 60 if policy else 0
    return dict(month=month, can_edit=can_edit, revision=agreement.revision if agreement else 0,
                policy=policy, tickets=rows, used_minutes=used, excluded_minutes=excluded,
                remaining_minutes=max(0, capacity - used) if policy else None,
                excess_minutes=max(0, used - capacity) if policy else None)


def maintenance(db: Session, user: CurrentUser, system_id: int, month: str, change: AgreementWrite | None = None):
    for code in ("systems", "tickets", "tasks", "projects"):
        exigir_destino(db, user, code, editar=bool(change and code == "systems"))
    query = consulta_visible(db, user).where(ClientSystem.id == system_id)
    system = db.scalar(query.with_for_update() if change else query)
    if not system:
        raise HTTPException(404, "Sistema no encontrado")
    can_edit = permite_destino(db, user, "systems", editar=True) and system.status != "retirado"
    current = db.scalar(select(Agreement).where(
        Agreement.organization_id == user.organization_id, Agreement.system_id == system_id,
        Agreement.month == month).order_by(Agreement.revision.desc()).limit(1))
    if change:
        if not can_edit:
            raise HTTPException(409, "El sistema está retirado")
        if (current.revision if current else 0) != change.revision:
            raise HTTPException(409, STALE)
        data = change.policy.model_dump(mode="json")
        if current and current.policy == data:
            raise HTTPException(409, "El acuerdo ya contiene esas condiciones")
        current = Agreement(organization_id=user.organization_id, system_id=system_id, month=month,
                            revision=change.revision + 1, policy=data, created_by=user.id)
        db.add(current)
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            raise HTTPException(409, STALE) from None
        result = _report(db, system, month, current, can_edit)
        AuditService(db).record(user.organization_id, "maintenance.agreed", "maintenance_agreements",
                                str(current.id), user.id)
        return result
    return _report(db, system, month, current, can_edit)
