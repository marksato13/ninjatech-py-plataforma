import json
from datetime import date, datetime, time, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import and_, case, func, select
from sqlalchemy.orm import Session

from app.common.alcance import limitar
from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.core.time_utils import utcnow
from app.db.models.client import Client
from app.db.models.device import Device
from app.db.models.enums import RoleCode
from app.db.models.integration import Integration
from app.db.models.security_event import SecurityEvent
from app.modules.collection.schemas import (
    SecurityEventDay,
    SecurityEventPage,
    SecurityEventRead,
    SecurityEventRule,
    SecurityEventSummary,
)

router = APIRouter(prefix="/security-events", tags=["security-events"])

_personal = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
_LIMA = timedelta(hours=-5)
_REGLAS = 5


def _filtros(
    client_id: int | None = None,
    integration_id: int | None = None,
    device_id: int | None = None,
    source_tool: str | None = Query(default=None, max_length=80),
    category: str | None = Query(default=None, max_length=60),
    severity: Literal["critical", "high", "medium", "low", "info"] | None = None,
) -> list:
    return [columna == valor for columna, valor in (
        (SecurityEvent.client_id, client_id),
        (SecurityEvent.integration_id, integration_id),
        (SecurityEvent.device_id, device_id),
        (SecurityEvent.source_tool, source_tool.lower() if source_tool else None),
        (SecurityEvent.category, category or None),
        (SecurityEvent.severity, severity),
    ) if valor is not None]


def _dias(cuantos: int) -> list[date]:
    """Los últimos días de Lima, hoy incluido."""
    hoy = (utcnow() + _LIMA).date()
    return [hoy - timedelta(days=n) for n in range(cuantos - 1, -1, -1)]


def _inicio(dia: date) -> datetime:
    return datetime.combine(dia, time.min) - _LIMA


@router.get("/", response_model=SecurityEventPage)
def list_security_events(
    filtros: list = Depends(_filtros),
    days: int | None = Query(default=None, ge=1, le=3650),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    current_user: CurrentUser = Depends(_personal),
    db: Session = Depends(get_db),
) -> SecurityEventPage:
    """Los más recientes primero. days son días de Lima, hoy incluido, como en el resumen."""
    filtros = [SecurityEvent.organization_id == current_user.organization_id, *filtros]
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


@router.get("/summary", response_model=SecurityEventSummary)
def summarize_security_events(
    filtros: list = Depends(_filtros),
    days: int = Query(default=30, ge=1, le=90),
    current_user: CurrentUser = Depends(_personal),
    db: Session = Depends(get_db),
) -> SecurityEventSummary:
    """Eventos por día de Lima, incluidos los días a cero, y las reglas más repetidas."""
    fechas = _dias(days)
    cortes = [_inicio(f) for f in (*fechas, fechas[-1] + timedelta(days=1))]
    e = SecurityEvent
    filtros = [e.organization_id == current_user.organization_id, *filtros,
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
