import json
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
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
from app.modules.collection.schemas import SecurityEventPage, SecurityEventRead

router = APIRouter(prefix="/security-events", tags=["security-events"])


@router.get("/", response_model=SecurityEventPage)
def list_security_events(
    client_id: int | None = None,
    integration_id: int | None = None,
    device_id: int | None = None,
    source_tool: str | None = Query(default=None, max_length=80),
    category: str | None = Query(default=None, max_length=60),
    severity: Literal["critical", "high", "medium", "low", "info"] | None = None,
    days: int | None = Query(default=None, ge=1, le=3650),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> SecurityEventPage:
    """Los más recientes primero."""
    filtros = [SecurityEvent.organization_id == current_user.organization_id]
    for columna, valor in (
        (SecurityEvent.client_id, client_id),
        (SecurityEvent.integration_id, integration_id),
        (SecurityEvent.device_id, device_id),
        (SecurityEvent.source_tool, source_tool.lower() if source_tool else None),
        (SecurityEvent.category, category or None),
        (SecurityEvent.severity, severity),
    ):
        if valor is not None:
            filtros.append(columna == valor)
    if days:
        filtros.append(SecurityEvent.occurred_at >= utcnow() - timedelta(days=days))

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
