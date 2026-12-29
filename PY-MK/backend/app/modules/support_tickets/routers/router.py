from datetime import date, datetime
from typing import Annotated


from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import StreamingResponse
from pydantic import BeforeValidator
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.support_tickets.schemas import (
    SupportTicketCreate,
    SupportTicketDetail,
    SupportTicketRead,
    SupportTicketUpdate,
    TicketClientDecision,
    TicketClientMessage,
    TicketConvert,
    TicketEstimate,
    TicketEventCreate,
    TicketEventRead,
    TicketFromFindingCreate,
    TicketImportResult,
    TicketStats,
)
from app.modules.support_tickets.services import ticket_excel_service
from app.modules.support_tickets.services.ticket_service import TicketService

router = APIRouter(prefix="/support-tickets", tags=["support-tickets"])

def _parse_calendar_date(value: object) -> object:
    # Pydantic convertiría YYYY-MM-DD en un datetime a medianoche.
    # Una fecha sin hora debe conservarse como fecha.
    if isinstance(value, str) and len(value) == 10:
        try:
            return date.fromisoformat(value)
        except ValueError:
            pass
    return value


TicketEndDate = Annotated[datetime | date | None, BeforeValidator(_parse_calendar_date)]


# ---------------------------------------------------------------------------
# Rutas estáticas primero (deben ir ANTES de /{ticket_id})
# ---------------------------------------------------------------------------

@router.get("/stats", response_model=TicketStats)
def get_ticket_stats(
    client_id: int | None = None,
    date_from: datetime | None = None,
    date_to: TicketEndDate = None,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> TicketStats:
    return TicketService(db, current_user).stats(client_id, date_from, date_to)


@router.get("/export-xlsx")
def export_tickets_xlsx(
    client_id: int | None = None,
    ticket_status: str | None = None,
    priority: str | None = None,
    date_from: datetime | None = None,
    date_to: TicketEndDate = None,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    buffer, filename = ticket_excel_service.export_tickets_xlsx(
        db, current_user, client_id, ticket_status, priority, date_from, date_to
    )
    return StreamingResponse(
        buffer,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------------------------------------------------------------------
# Listado general
# ---------------------------------------------------------------------------

@router.get("/", response_model=list[SupportTicketRead])
def list_tickets(
    client_id: int | None = None,
    ticket_status: str | None = None,
    priority: str | None = None,
    date_from: datetime | None = None,
    date_to: TicketEndDate = None,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[SupportTicketRead]:
    tickets = TicketService(db, current_user).list(client_id, ticket_status, priority, date_from, date_to)
    return [SupportTicketRead.model_validate(t) for t in tickets]


# ---------------------------------------------------------------------------
# Crear
# ---------------------------------------------------------------------------

@router.post("/", response_model=SupportTicketRead, status_code=status.HTTP_201_CREATED)
def create_ticket(
    payload: SupportTicketCreate,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> SupportTicketRead:
    return SupportTicketRead.model_validate(TicketService(db, current_user).create_requested(payload))


@router.post("/import", response_model=TicketImportResult)
async def import_tickets_xlsx(
    file: UploadFile = File(...),
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> TicketImportResult:
    if not file.filename or not file.filename.endswith((".xlsx", ".xls")):
        raise HTTPException(status_code=400, detail="El archivo debe ser .xlsx o .xls")

    return ticket_excel_service.import_tickets_xlsx(db, current_user, await file.read())


# ---------------------------------------------------------------------------
# Crear ticket desde hallazgo — ruta estática antes de /{ticket_id}
# ---------------------------------------------------------------------------

@router.post(
    "/from-finding/{finding_id}",
    response_model=SupportTicketRead,
    status_code=status.HTTP_201_CREATED,
)
def create_ticket_from_finding(
    finding_id: int,
    payload: TicketFromFindingCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> SupportTicketRead:
    return SupportTicketRead.model_validate(
        TicketService(db, current_user).create_from_finding(finding_id, payload)
    )


# ---------------------------------------------------------------------------
# Rutas con path param /{ticket_id} — siempre al final
# ---------------------------------------------------------------------------

@router.get("/{ticket_id}", response_model=SupportTicketDetail)
def get_ticket(
    ticket_id: int,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> SupportTicketDetail:
    return TicketService(db, current_user).detail(ticket_id)


@router.patch("/{ticket_id}", response_model=SupportTicketRead)
def update_ticket(
    ticket_id: int,
    payload: SupportTicketUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> SupportTicketRead:
    return SupportTicketRead.model_validate(TicketService(db, current_user).update(ticket_id, payload))


@router.delete("/{ticket_id}")
def delete_ticket(
    ticket_id: int,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    TicketService(db, current_user).delete(ticket_id)
    return {"message": "Ticket deleted"}


@router.post("/{ticket_id}/events", response_model=TicketEventRead, status_code=status.HTTP_201_CREATED)
def add_ticket_event(
    ticket_id: int,
    payload: TicketEventCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> TicketEventRead:
    return TicketEventRead.model_validate(TicketService(db, current_user).add_event(ticket_id, payload))


@router.post("/{ticket_id}/messages", response_model=TicketEventRead, status_code=status.HTTP_201_CREATED)
def add_client_message(
    ticket_id: int,
    payload: TicketClientMessage,
    current_user: CurrentUser = Depends(require_roles(RoleCode.CLIENT.value)),
    db: Session = Depends(get_db),
) -> TicketEventRead:
    """D-29: el cliente responde en su ticket. Otro cliente o un ticket ajeno reciben 404."""
    return TicketEventRead.model_validate(TicketService(db, current_user).add_client_message(ticket_id, payload))


# ---------------------------------------------------------------------------
# 35-P-03 · solicitudes de cambio
# ---------------------------------------------------------------------------

@router.post("/{ticket_id}/estimate", response_model=SupportTicketRead)
def estimate_change(
    ticket_id: int,
    payload: TicketEstimate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> SupportTicketRead:
    """El equipo estima las horas de un cambio."""
    return SupportTicketRead.model_validate(TicketService(db, current_user).estimate(ticket_id, payload))


@router.post("/{ticket_id}/client-decision", response_model=SupportTicketRead)
def decide_change(
    ticket_id: int,
    payload: TicketClientDecision,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value, RoleCode.CLIENT.value
        )
    ),
    db: Session = Depends(get_db),
) -> SupportTicketRead:
    """El cliente aprueba o rechaza la estimación. El equipo recibe 403: no decide por él."""
    return SupportTicketRead.model_validate(TicketService(db, current_user).decide(ticket_id, payload))


@router.post("/{ticket_id}/convert", response_model=SupportTicketRead)
def convert_change(
    ticket_id: int,
    payload: TicketConvert,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)),
    db: Session = Depends(get_db),
) -> SupportTicketRead:
    """El admin convierte un cambio aprobado en una tarea de un proyecto existente o nuevo."""
    return SupportTicketRead.model_validate(TicketService(db, current_user).convert(ticket_id, payload))
