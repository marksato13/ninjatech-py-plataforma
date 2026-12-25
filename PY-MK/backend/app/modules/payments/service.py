"""Reglas de los hitos de pago: quién los ve, quién los cambia y qué queda en la auditoría."""

from __future__ import annotations

import json
from collections.abc import Iterable
from datetime import date, datetime
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.modulos_persona import exigir_destino
from app.core.time_utils import utcnow
from app.db.models.client import Client
from app.db.models.client_profile import ClientProfile
from app.db.models.enums import RoleCode
from app.db.models.payment_milestone import PaymentMilestone
from app.db.models.project import Project
from app.modules.audit.services.audit_service import AuditService
from app.modules.alerts.services.schedule import LIMA
from app.modules.auth.schemas import CurrentUser
from app.modules.payments.schemas import (
    CobroOut,
    CobrosOut,
    HitoClienteOut,
    HitoIn,
    HitoOut,
    HitosOut,
    HitoUpdate,
    PagosClienteOut,
    TotalOut,
)

_ADMINS = {RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value}


# --------------------------------------------------------------------------
# Acceso
# --------------------------------------------------------------------------


def _proyecto(db: Session, user: CurrentUser, project_id: int) -> tuple[Project, bool]:
    """(proyecto, puede_gestionar). 404 si no le corresponde; 403 si su rol no ve pagos."""
    if user.role not in _ADMINS and user.role != RoleCode.CLIENT.value:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")
    nada = HTTPException(status.HTTP_404_NOT_FOUND, "Proyecto no encontrado")
    p = db.get(Project, project_id)
    if p is None:
        raise nada
    if user.role in _ADMINS:
        if p.organization_id != user.organization_id:
            raise nada
        return p, True
    perfil = db.scalar(select(ClientProfile).where(ClientProfile.user_id == user.id))
    if perfil is None or p.client_id != perfil.client_id or p.organization_id != user.organization_id:
        raise nada
    return p, False


def _hito_gestionable(db: Session, user: CurrentUser, milestone_id: int) -> PaymentMilestone:
    if user.role not in _ADMINS:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")
    h = db.get(PaymentMilestone, milestone_id)
    if h is None or h.organization_id != user.organization_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Hito no encontrado")
    return h


# --------------------------------------------------------------------------
# Vista
# --------------------------------------------------------------------------


def _hoy() -> date:
    """El día de Lima. En UTC, un pago que vence hoy salía vencido desde las siete de la noche."""
    return datetime.now(LIMA).date()


def _out(h: PaymentMilestone, hoy: date) -> HitoOut:
    return HitoOut(
        id=h.id, project_id=h.project_id, title=h.title, amount=h.amount, currency=h.currency,
        due_date=h.due_date, status=h.status, note=h.note, paid_at=h.paid_at,
        overdue=h.status != "paid" and h.due_date is not None and h.due_date < hoy,
    )


def _totales(hitos: Iterable[PaymentMilestone]) -> list[TotalOut]:
    """Pagado y por cobrar, separados por moneda: soles y dólares no se suman."""
    totales: dict[str, TotalOut] = {}
    for h in hitos:
        t = totales.setdefault(h.currency, TotalOut(currency=h.currency, total=Decimal("0"),
                                                    paid=Decimal("0"), pending=Decimal("0")))
        t.total += h.amount
        if h.status == "paid":
            t.paid += h.amount
        else:
            t.pending += h.amount
    return sorted(totales.values(), key=lambda t: t.currency)


def _vista(db: Session, p: Project, puede: bool) -> HitosOut:
    hitos = db.scalars(
        select(PaymentMilestone)
        .where(PaymentMilestone.project_id == p.id)
        .order_by(PaymentMilestone.due_date.is_(None), PaymentMilestone.due_date, PaymentMilestone.id)
    ).all()
    hoy = _hoy()
    return HitosOut(project_id=p.id, can_manage=puede, milestones=[_out(h, hoy) for h in hitos],
                    totals=_totales(hitos))


def _auditar(db: Session, user: CurrentUser, h: PaymentMilestone, accion: str, extra: dict | None = None) -> None:
    datos = {"project_id": h.project_id, "status": h.status, "amount": str(h.amount), "currency": h.currency}
    datos.update(extra or {})
    AuditService(db).record(
        organization_id=h.organization_id, action=accion, entity_type="payment_milestone",
        entity_id=str(h.id), user_id=user.id, metadata_json=json.dumps(datos, ensure_ascii=False),
    )


def _fijar_estado(h: PaymentMilestone, nuevo: str) -> None:
    if nuevo == "paid" and h.paid_at is None:
        h.paid_at = utcnow()
    if nuevo != "paid":
        h.paid_at = None
    h.status = nuevo


# --------------------------------------------------------------------------
# Operaciones
# --------------------------------------------------------------------------


def ver_hitos(db: Session, user: CurrentUser, project_id: int) -> HitosOut:
    p, puede = _proyecto(db, user, project_id)
    return _vista(db, p, puede)


def ver_pagos_del_cliente(db: Session, user: CurrentUser, client_id: int) -> PagosClienteOut:
    """Los hitos de todos los proyectos del cliente, en una sola consulta.

    Exige Clientes y Proyectos. Un admin limitado a unas líneas recibe solo los
    de sus proyectos: el filtro por línea se aplica en la sesión.
    """
    exigir_destino(db, user, "clients")
    exigir_destino(db, user, "projects")
    propio = db.scalar(select(Client.id).where(
        Client.id == client_id, Client.organization_id == user.organization_id))
    if propio is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cliente no encontrado")
    filas = db.execute(
        select(PaymentMilestone, Project.name)
        .join(Project, Project.id == PaymentMilestone.project_id)
        .where(Project.client_id == client_id, Project.organization_id == user.organization_id,
               PaymentMilestone.organization_id == user.organization_id)
        .order_by(PaymentMilestone.due_date.is_(None), PaymentMilestone.due_date, PaymentMilestone.id)
    ).all()
    hoy = _hoy()
    return PagosClienteOut(
        client_id=client_id,
        milestones=[HitoClienteOut(**_out(h, hoy).model_dump(), project_name=nombre) for h, nombre in filas],
        totals=_totales(h for h, _ in filas),
    )


def ver_cobros(db: Session, user: CurrentUser) -> CobrosOut:
    """Los hitos de todos los proyectos, en una sola consulta. Solo super admin y admin con Proyectos.

    El nombre del cliente sale aunque no tenga Clientes: ese módulo apagado sigue sirviendo nombres
    (`SOLO_NOMBRE`). El filtro por línea se aplica en la sesión.
    """
    exigir_destino(db, user, "projects")
    filas = db.execute(
        select(PaymentMilestone, Project.name, Project.line_id, Project.client_id, Client.company_name)
        .join(Project, Project.id == PaymentMilestone.project_id)
        .outerjoin(Client, Client.id == Project.client_id)
        .where(Project.organization_id == user.organization_id,
               PaymentMilestone.organization_id == user.organization_id)
        .order_by(PaymentMilestone.due_date.is_(None), PaymentMilestone.due_date, PaymentMilestone.id)
    ).all()
    hoy = _hoy()
    return CobrosOut(milestones=[
        CobroOut(**_out(h, hoy).model_dump(), project_name=proyecto, line_id=linea,
                 client_id=cliente, client_name=empresa)
        for h, proyecto, linea, cliente, empresa in filas
    ])


def crear_hito(db: Session, user: CurrentUser, project_id: int, payload: HitoIn) -> HitosOut:
    p, puede = _proyecto(db, user, project_id)
    if not puede:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")
    h = PaymentMilestone(
        organization_id=p.organization_id, project_id=p.id, title=payload.title.strip(),
        amount=payload.amount, currency=payload.currency, due_date=payload.due_date,
        note=(payload.note or "").strip() or None, created_by=user.id, status="pending",
    )
    _fijar_estado(h, payload.status)
    db.add(h)
    db.flush()
    _auditar(db, user, h, "payment_milestone.created")
    db.commit()
    return _vista(db, p, True)


def editar_hito(db: Session, user: CurrentUser, milestone_id: int, payload: HitoUpdate) -> HitosOut:
    h = _hito_gestionable(db, user, milestone_id)
    anterior = h.status
    cambios = payload.model_dump(exclude_unset=True)
    if "title" in cambios and cambios["title"] is not None:
        h.title = cambios["title"].strip()
    if cambios.get("amount") is not None:
        h.amount = cambios["amount"]
    if cambios.get("currency") is not None:
        h.currency = cambios["currency"]
    if "due_date" in cambios:
        h.due_date = cambios["due_date"]
    if "note" in cambios:
        h.note = (cambios["note"] or "").strip() or None
    if cambios.get("status") is not None:
        _fijar_estado(h, cambios["status"])
    db.flush()
    accion = "payment_milestone.status_updated" if h.status != anterior else "payment_milestone.updated"
    _auditar(db, user, h, accion, {"from": anterior} if h.status != anterior else None)
    db.commit()
    return _vista(db, db.get(Project, h.project_id), True)


def quitar_hito(db: Session, user: CurrentUser, milestone_id: int) -> HitosOut:
    h = _hito_gestionable(db, user, milestone_id)
    if h.status == "paid":
        # Un pago registrado es historia: se corrige editandolo, no borrandolo.
        raise HTTPException(status.HTTP_409_CONFLICT, "Un hito pagado no se puede quitar.")
    proyecto = db.get(Project, h.project_id)
    _auditar(db, user, h, "payment_milestone.deleted", {"title": h.title})
    db.delete(h)
    db.commit()
    return _vista(db, proyecto, True)
