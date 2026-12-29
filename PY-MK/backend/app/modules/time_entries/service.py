"""Reglas del registro de horas: quién anota dónde, quién corrige y cómo se suma."""

from __future__ import annotations

import json
from datetime import date, timedelta

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.time_utils import utcnow
from app.db.models.enums import RoleCode
from app.db.models.project import Project
from app.db.models.project_task import ProjectTask
from app.db.models.time_entry import TimeEntry
from app.db.models.user import User
from app.db.models.work_order import Quote, WorkOrder, WorkRequest
from app.db.models.work_order_project import WorkOrderProject
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.time_entries.schemas import MAX_MINUTOS, HorasIn, HorasOut, HorasUpdate, TotalHorasOut

_ADMINS = {RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value}
_NO_TAREA = HTTPException(status.HTTP_404_NOT_FOUND, "Tarea no encontrada")
_NO_ORDEN = HTTPException(status.HTTP_404_NOT_FOUND, "Orden de trabajo no encontrada")
_NO_HORAS = HTTPException(status.HTTP_404_NOT_FOUND, "Anotación de horas no encontrada")


def hoy_lima() -> date:
    """Lima está en UTC-5 todo el año."""
    return (utcnow() - timedelta(hours=5)).date()


# --------------------------------------------------------------------------
# A qué se dedicaron las horas
# --------------------------------------------------------------------------


def _tarea(db: Session, user: CurrentUser, task_id: int) -> ProjectTask:
    # Con `select` y no `get`: así actúa el filtro por línea aunque la fila ya esté en la sesión.
    t = db.scalar(select(ProjectTask).where(ProjectTask.id == task_id))
    if t is None or t.organization_id != user.organization_id:
        raise _NO_TAREA
    # El colaborador anota solo en lo que tiene asignado; el admin en lo que ve (el filtro por línea ya actúa).
    if user.role not in _ADMINS and t.assigned_user_id != user.id:
        raise _NO_TAREA
    return t


def _orden(db: Session, user: CurrentUser, order_id: int) -> WorkOrder:
    o = db.scalar(select(WorkOrder).where(WorkOrder.id == order_id))
    if o is None or o.organization_id != user.organization_id:
        raise _NO_ORDEN
    if user.role not in _ADMINS and o.assigned_to != user.id:
        raise _NO_ORDEN
    return o


def _proyecto_de_orden(db: Session, order_id: int) -> int | None:
    """El proyecto de la orden si abarca uno solo; con varios o ninguno, sin proyecto."""
    ids = db.scalars(select(WorkOrderProject.project_id).where(WorkOrderProject.work_order_id == order_id).limit(2)).all()
    return ids[0] if len(ids) == 1 else None


def _etiquetas(db: Session, filas: list[TimeEntry]) -> dict[int, str]:
    tareas = {t.id: t.title for t in db.scalars(
        select(ProjectTask).where(ProjectTask.id.in_({f.task_id for f in filas if f.task_id})))}
    ordenes = {oid: (numero, titulo) for oid, numero, titulo in db.execute(
        select(WorkOrder.id, WorkOrder.number, WorkRequest.title)
        .join(Quote, Quote.id == WorkOrder.quote_id).join(WorkRequest, WorkRequest.id == Quote.request_id)
        .where(WorkOrder.id.in_({f.work_order_id for f in filas if f.work_order_id})))}
    salida: dict[int, str] = {}
    for f in filas:
        if f.task_id and f.task_id in tareas:
            salida[f.id] = f"Tarea #{f.task_id} · {tareas[f.task_id]}"
        elif f.work_order_id and f.work_order_id in ordenes:
            numero, titulo = ordenes[f.work_order_id]
            salida[f.id] = f"Orden {numero} · {titulo}"
        else:
            salida[f.id] = "Tarea u orden ya no disponible"
    return salida


def _salida(db: Session, filas: list[TimeEntry]) -> list[HorasOut]:
    nombres = _etiquetas(db, filas)
    campos = ("id", "user_id", "task_id", "work_order_id", "project_id", "work_date", "minutes", "note",
              "created_at", "updated_at")
    return [HorasOut(**{c: getattr(f, c) for c in campos}, item_label=nombres[f.id]) for f in filas]


# --------------------------------------------------------------------------
# Reglas de lo anotado
# --------------------------------------------------------------------------


def _validar_dia(db: Session, user: CurrentUser, dia: date, minutos: int, sin: int | None = None) -> None:
    if dia > hoy_lima():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "No se pueden anotar horas de un día que aún no llega.")
    # Una anotación a la vez por persona: dos simultáneas sumarían cada una sin ver la otra.
    # `key_share`: no frena a quien solo guarda filas que apuntan a esta persona.
    db.execute(select(User.id).where(User.id == user.id).with_for_update(key_share=True))
    stmt = select(func.coalesce(func.sum(TimeEntry.minutes), 0)).where(
        TimeEntry.organization_id == user.organization_id, TimeEntry.user_id == user.id, TimeEntry.work_date == dia)
    if sin is not None:
        stmt = stmt.where(TimeEntry.id != sin)
    ya = int(db.scalar(stmt) or 0)
    if ya + minutos > MAX_MINUTOS:
        libre = max(0, MAX_MINUTOS - ya)
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            f"Con estas horas pasarías de 24 h el {dia.strftime('%d/%m/%Y')}. "
            f"Ese día te quedan {libre // 60} h {libre % 60:02d} min por anotar.",
        )


def _nota(texto: str | None) -> str | None:
    limpio = (texto or "").strip()
    return limpio or None


def _propia(db: Session, user: CurrentUser, entry_id: int) -> TimeEntry:
    """Cada persona corrige solo lo suyo, también el admin. Lo ajeno no existe para ella."""
    f = db.scalar(select(TimeEntry).where(TimeEntry.id == entry_id).with_for_update())
    if f is None or f.organization_id != user.organization_id or f.user_id != user.id:
        raise _NO_HORAS
    return f


def _huella(f: TimeEntry) -> dict:
    # Sin el texto de la nota: puede llevar datos personales y no hace falta para el rastro.
    return {"work_date": f.work_date.isoformat(), "minutes": f.minutes, "has_note": bool(f.note)}


# --------------------------------------------------------------------------
# Acciones
# --------------------------------------------------------------------------


def anotar(db: Session, user: CurrentUser, payload: HorasIn) -> HorasOut:
    if payload.task_id is not None:
        tarea = _tarea(db, user, payload.task_id)
        proyecto = tarea.project_id
    else:
        assert payload.work_order_id is not None
        _orden(db, user, payload.work_order_id)
        proyecto = _proyecto_de_orden(db, payload.work_order_id)
    _validar_dia(db, user, payload.work_date, payload.minutes)
    f = TimeEntry(organization_id=user.organization_id, user_id=user.id, task_id=payload.task_id,
                  work_order_id=payload.work_order_id, project_id=proyecto, work_date=payload.work_date,
                  minutes=payload.minutes, note=_nota(payload.note))
    db.add(f)
    db.flush()
    AuditService(db).record(user.organization_id, "time_entry.created", "time_entry", str(f.id), user.id,
                            metadata_json=json.dumps({**_huella(f), "task_id": f.task_id,
                                                      "work_order_id": f.work_order_id}))
    db.refresh(f)
    return _salida(db, [f])[0]


def corregir(db: Session, user: CurrentUser, entry_id: int, payload: HorasUpdate) -> HorasOut:
    f = _propia(db, user, entry_id)
    antes = _huella(f)
    cambios = payload.model_dump(exclude_unset=True)
    dia = cambios.get("work_date") or f.work_date
    minutos = cambios.get("minutes") or f.minutes
    if "work_date" in cambios or "minutes" in cambios:
        _validar_dia(db, user, dia, minutos, sin=f.id)
    f.work_date, f.minutes = dia, minutos
    if "note" in cambios:
        f.note = _nota(cambios["note"])
    db.flush()
    despues = _huella(f)
    if despues != antes or "note" in cambios:
        AuditService(db).record(user.organization_id, "time_entry.updated", "time_entry", str(f.id), user.id,
                                metadata_json=json.dumps({"before": antes, "after": despues}))
    else:
        db.commit()
    db.refresh(f)
    return _salida(db, [f])[0]


def quitar(db: Session, user: CurrentUser, entry_id: int) -> HorasOut:
    f = _propia(db, user, entry_id)
    salida = _salida(db, [f])[0]
    huella = {**_huella(f), "task_id": f.task_id, "work_order_id": f.work_order_id, "project_id": f.project_id}
    db.delete(f)
    db.flush()
    AuditService(db).record(user.organization_id, "time_entry.deleted", "time_entry", str(entry_id), user.id,
                            metadata_json=json.dumps(huella))
    return salida


def mis_horas(db: Session, user: CurrentUser, task_id: int | None, work_order_id: int | None,
              date_from: date | None, date_to: date | None) -> list[HorasOut]:
    stmt = select(TimeEntry).where(TimeEntry.organization_id == user.organization_id, TimeEntry.user_id == user.id)
    if task_id is not None:
        stmt = stmt.where(TimeEntry.task_id == task_id)
    if work_order_id is not None:
        stmt = stmt.where(TimeEntry.work_order_id == work_order_id)
    if date_from is not None:
        stmt = stmt.where(TimeEntry.work_date >= date_from)
    if date_to is not None:
        stmt = stmt.where(TimeEntry.work_date <= date_to)
    filas = list(db.scalars(stmt.order_by(TimeEntry.work_date.desc(), TimeEntry.id.desc()).limit(500)))
    return _salida(db, filas)


def resumen(db: Session, user: CurrentUser, project_id: int | None, date_from: date | None,
            date_to: date | None) -> list[TotalHorasOut]:
    if project_id is not None:
        p = db.scalar(select(Project).where(Project.id == project_id))
        if p is None or p.organization_id != user.organization_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Proyecto no encontrado")
    stmt = (
        select(TimeEntry.user_id, User.full_name, TimeEntry.project_id, Project.name,
               func.sum(TimeEntry.minutes))
        .join(User, User.id == TimeEntry.user_id)
        .outerjoin(Project, Project.id == TimeEntry.project_id)
        .where(TimeEntry.organization_id == user.organization_id)
        .group_by(TimeEntry.user_id, User.full_name, TimeEntry.project_id, Project.name)
        .order_by(User.full_name, Project.name)
    )
    if project_id is not None:
        stmt = stmt.where(TimeEntry.project_id == project_id)
    if date_from is not None:
        stmt = stmt.where(TimeEntry.work_date >= date_from)
    if date_to is not None:
        stmt = stmt.where(TimeEntry.work_date <= date_to)
    return [TotalHorasOut(user_id=uid, user_name=nombre, project_id=pid, project_name=pnombre, minutes=int(total))
            for uid, nombre, pid, pnombre, total in db.execute(stmt)]
