from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.collection.schemas import SecurityEventPage, SecurityEventSummary
from app.modules.collection.services import security_event_queries
from app.modules.collection.services.security_event_queries import EventFilters

router = APIRouter(prefix="/security-events", tags=["security-events"])

_personal = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)


def _filtros(
    client_id: int | None = None,
    integration_id: int | None = None,
    device_id: int | None = None,
    source_tool: str | None = Query(default=None, max_length=80),
    category: str | None = Query(default=None, max_length=60),
    severity: Literal["critical", "high", "medium", "low", "info"] | None = None,
) -> EventFilters:
    return EventFilters(client_id, integration_id, device_id, source_tool, category, severity)


@router.get("/", response_model=SecurityEventPage)
def list_security_events(
    filtros: EventFilters = Depends(_filtros),
    days: int | None = Query(default=None, ge=1, le=3650),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    current_user: CurrentUser = Depends(_personal),
    db: Session = Depends(get_db),
) -> SecurityEventPage:
    """Los más recientes primero. days son días de Lima, hoy incluido, como en el resumen."""
    return security_event_queries.list_security_events(db, current_user, filtros, days, limit, offset)


@router.get("/summary", response_model=SecurityEventSummary)
def summarize_security_events(
    filtros: EventFilters = Depends(_filtros),
    days: int = Query(default=30, ge=1, le=90),
    current_user: CurrentUser = Depends(_personal),
    db: Session = Depends(get_db),
) -> SecurityEventSummary:
    """Eventos por día de Lima, incluidos los días a cero, y las reglas más repetidas."""
    return security_event_queries.summarize_security_events(db, current_user, filtros, days)
