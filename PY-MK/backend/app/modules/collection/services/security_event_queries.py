"""Consulta de los eventos de seguridad: listado y resumen por día de Lima."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from sqlalchemy import and_, case, func, select
from sqlalchemy.orm import Session

from app.common.alcance import limitar
from app.common.deps.auth import CurrentUser
from app.core.time_utils import utcnow
from app.db.models.client import Client
from app.db.models.device import Device
from app.db.models.integration import Integration
from app.db.models.security_event import SecurityEvent
from app.modules.collection.schemas import (
    SecurityEventDay,
    SecurityEventPage,
    SecurityEventRead,
    SecurityEventRule,
    SecurityEventSummary,
)


_LIMA = timedelta(hours=-5)
_REGLAS = 5


@dataclass(frozen=True)
class EventFilters:
    client_id: int | None
    integration_id: int | None
    device_id: int | None
    source_tool: str | None
    category: str | None
    severity: str | None


def _condiciones(f: EventFilters) -> list:
    return [columna == valor for columna, valor in (
        (SecurityEvent.client_id, f.client_id),
        (SecurityEvent.integration_id, f.integration_id),
        (SecurityEvent.device_id, f.device_id),
        (SecurityEvent.source_tool, f.source_tool.lower() if f.source_tool else None),
        (SecurityEvent.category, f.category or None),
        (SecurityEvent.severity, f.severity),
    ) if valor is not None]


def _dias(cuantos: int) -> list[date]:
    """Los últimos días de Lima, hoy incluido."""
    hoy = (utcnow() + _LIMA).date()
    return [hoy - timedelta(days=n) for n in range(cuantos - 1, -1, -1)]


def _inicio(dia: date) -> datetime:
    return datetime.combine(dia, time.min) - _LIMA


def list_security_events(
    db: Session, current_user: CurrentUser, filters: EventFilters, days: int | None, limit: int, offset: int
) -> SecurityEventPage:
    filtros = [SecurityEvent.organization_id == current_user.organization_id, *_condiciones(filters)]
    if days:
        filtros.append(SecurityEvent.occurred_at >= _inicio(_dias(days)[0]))

    total = db.scalar(limitar(select(func.count(SecurityEvent.id)).where(*filtros), current_user, SecurityEvent.client_id))
    filas = db.execute(limitar(
        select(SecurityEvent, Integration.name, Client.company_name, Device.hostname)
        .join(Integration, SecurityEvent.integration_id == Integration.id)
        .outerjoin(Client, SecurityEvent.client_id == Client.id)
        .outerjoin(Device, SecurityEvent.device_id == Device.id)
        .where(*filtros), current_user, SecurityEvent.client_id,
    ).order_by(SecurityEvent.occurred_at.desc(), SecurityEvent.id.desc()).limit(limit).offset(offset)).all()
    return SecurityEventPage(total=total or 0, items=[
        SecurityEventRead(
            id=e.id, client_id=e.client_id, client_name=cliente, integration_id=e.integration_id,
            integration_name=consola, device_id=e.device_id, device_hostname=equipo, source_tool=e.source_tool,
            category=e.category, severity=e.severity, source_ip=e.source_ip, rule_id=e.rule_id,
            rule_name=e.rule_name, extra=json.loads(e.extra) if e.extra else {}, is_simulated=e.is_simulated,
            occurred_at=e.occurred_at,
        ) for e, consola, cliente, equipo in filas
    ])


def summarize_security_events(
    db: Session, current_user: CurrentUser, filters: EventFilters, days: int
) -> SecurityEventSummary:
    fechas = _dias(days)
    cortes = [_inicio(f) for f in (*fechas, fechas[-1] + timedelta(days=1))]
    e = SecurityEvent
    filtros = [e.organization_id == current_user.organization_id, *_condiciones(filters),
               e.occurred_at >= cortes[0], e.occurred_at < cortes[-1]]

    # Una columna por día: agrupar por fecha local se escribe distinto en cada base de datos.
    por_dia = [func.count(case((and_(e.occurred_at >= a, e.occurred_at < b), 1)))
               for a, b in zip(cortes, cortes[1:], strict=False)]
    simulados, *cuentas = db.execute(limitar(
        select(func.count(case((e.is_simulated.is_(True), 1))), *por_dia).select_from(e).where(*filtros),
        current_user, e.client_id)).one()
    cuantos = func.count(e.id)
    reglas = db.execute(limitar(
        select(e.source_tool, e.rule_id, e.rule_name, cuantos).where(*filtros), current_user, e.client_id,
    ).group_by(e.source_tool, e.rule_id, e.rule_name).order_by(cuantos.desc(), e.rule_name).limit(_REGLAS)).all()
    return SecurityEventSummary(
        total=sum(cuentas), simulated=simulados,
        by_day=[SecurityEventDay(date=f, count=n) for f, n in zip(fechas, cuentas, strict=True)],
        top_rules=[SecurityEventRule(source_tool=h, rule_id=i, rule_name=r, count=n) for h, i, r, n in reglas],
    )
