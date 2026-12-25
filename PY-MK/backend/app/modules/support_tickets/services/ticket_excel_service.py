"""Tickets en Excel: exportación con la plantilla de la empresa e importación por filas."""

from __future__ import annotations

import io
from datetime import date, datetime

import openpyxl
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser
from app.core.time_utils import utcnow
from app.db.models.enums import TicketPriority, TicketStatus
from app.db.models.support_ticket import SupportTicket
from app.modules.audit.services.audit_service import AuditService
from app.modules.reports.services.exports import record_export
from app.modules.support_tickets.schemas import SupportTicketCreate, TicketImportResult
from app.modules.support_tickets.services.ticket_service import TicketService


_VALID_PRIORITIES = {v.value for v in TicketPriority}
_IMPORT_COLS = ["client_id", "title", "priority", "description", "category", "integration_id", "device_id"]


def export_tickets_xlsx(
    db: Session,
    current_user: CurrentUser,
    client_id: int | None,
    ticket_status: str | None,
    priority: str | None,
    date_from: datetime | None,
    date_to: datetime | date | None,
) -> tuple[io.BytesIO, str]:
    svc = TicketService(db, current_user)
    tickets = svc.query_for_export(client_id, ticket_status, priority, date_from, date_to)

    wb = _build_tickets_workbook(tickets)
    buffer = io.BytesIO()
    wb.save(buffer)
    buffer.seek(0)

    filename = f"tickets_{utcnow().strftime('%Y%m%d_%H%M%S')}.xlsx"
    record_export(db, current_user, "support_ticket.export", client_id, f"count:{len(tickets)}")
    return buffer, filename


def import_tickets_xlsx(db: Session, current_user: CurrentUser, content: bytes) -> TicketImportResult:
    try:
        wb = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception:
        raise HTTPException(status_code=400, detail="No se pudo leer el archivo Excel")

    ws = wb.active
    rows = list(ws.iter_rows(values_only=True))
    if not rows:
        raise HTTPException(status_code=400, detail="El archivo está vacío")

    raw_headers = [str(h).strip().lower().replace(" ", "_") if h else "" for h in rows[0]]
    col_idx: dict[str, int] = {col: raw_headers.index(col) for col in _IMPORT_COLS if col in raw_headers}

    missing_required = {"client_id", "title", "priority"} - col_idx.keys()
    if missing_required:
        raise HTTPException(
            status_code=400,
            detail=f"Columnas requeridas faltantes: {', '.join(missing_required)}",
        )

    created = 0
    skipped = 0
    errors: list[str] = []

    def _cell(row: tuple, col: str):
        idx = col_idx.get(col)
        return row[idx] if idx is not None and idx < len(row) else None

    for row_num, row in enumerate(rows[1:], start=2):
        client_id_val = _cell(row, "client_id")
        title_val = _cell(row, "title")
        priority_val = str(_cell(row, "priority") or "").strip().lower()

        if not client_id_val or not title_val:
            errors.append(f"Fila {row_num}: client_id y title son obligatorios")
            skipped += 1
            continue

        if priority_val not in _VALID_PRIORITIES:
            errors.append(f"Fila {row_num}: priority '{priority_val}' no válido — usar: {', '.join(_VALID_PRIORITIES)}")
            skipped += 1
            continue

        try:
            # Las mismas comprobaciones que el alta normal: un Excel no puede
            # colar clientes, integraciones ni equipos de otra organizacion.
            TicketService(db, current_user)._validar_referencias(SupportTicketCreate(
                client_id=int(client_id_val),
                title=str(title_val).strip(),
                priority=priority_val,
                integration_id=int(_cell(row, "integration_id")) if _cell(row, "integration_id") else None,
                device_id=int(_cell(row, "device_id")) if _cell(row, "device_id") else None,
            ))
        except HTTPException as exc:
            errors.append(f"Fila {row_num}: {exc.detail}")
            skipped += 1
            continue

        try:
            db.add(SupportTicket(
                organization_id=current_user.organization_id,
                client_id=int(client_id_val),
                title=str(title_val).strip(),
                description=str(_cell(row, "description") or "").strip() or None,
                category=str(_cell(row, "category") or "").strip() or None,
                priority=TicketPriority(priority_val),
                status=TicketStatus.OPEN,
                integration_id=int(_cell(row, "integration_id")) if _cell(row, "integration_id") else None,
                device_id=int(_cell(row, "device_id")) if _cell(row, "device_id") else None,
            ))
            created += 1
        except Exception as exc:
            errors.append(f"Fila {row_num}: {exc}")
            skipped += 1

    if created:
        db.commit()
        AuditService(db).record(
            current_user.organization_id,
            "support_ticket.import",
            "support_tickets",
            f"batch:{created}",
            current_user.id,
        )

    return TicketImportResult(created=created, skipped=skipped, errors=errors)


def _build_tickets_workbook(tickets: list) -> openpyxl.Workbook:
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Tickets"

    COLOR_HEADER_BG = "1E293B"
    COLOR_HEADER_FG = "F8FAFC"
    COLOR_ALT_ROW   = "F1F5F9"
    COLOR_BORDER    = "CBD5E1"

    thin = Side(style="thin", color=COLOR_BORDER)
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    header_fill = PatternFill("solid", fgColor=COLOR_HEADER_BG)
    alt_fill    = PatternFill("solid", fgColor=COLOR_ALT_ROW)
    header_font = Font(bold=True, color=COLOR_HEADER_FG, name="Calibri", size=11)
    data_font   = Font(name="Calibri", size=10)

    columns = [
        ("ID",              8),
        ("Cliente ID",     12),
        ("Título",         40),
        ("Categoría",      18),
        ("Prioridad",      12),
        ("Estado",         14),
        ("Asignado a",     14),
        ("Fecha apertura", 20),
        ("Fecha cierre",   20),
        ("Resolución",     50),
    ]

    for col_num, (col_name, col_width) in enumerate(columns, start=1):
        cell = ws.cell(row=1, column=col_num, value=col_name)
        cell.font = header_font
        cell.fill = header_fill
        cell.border = border
        cell.alignment = Alignment(horizontal="center", vertical="center")
        ws.column_dimensions[get_column_letter(col_num)].width = col_width

    ws.row_dimensions[1].height = 22
    ws.freeze_panes = "A2"

    for row_num, t in enumerate(tickets, start=2):
        fill = alt_fill if row_num % 2 == 0 else None
        values = [
            t.id, t.client_id, t.title, t.category or "",
            str(t.priority), str(t.status), t.assigned_to or "",
            t.opened_at.strftime("%Y-%m-%d %H:%M") if t.opened_at else "",
            t.closed_at.strftime("%Y-%m-%d %H:%M") if t.closed_at else "",
            t.resolution or "",
        ]
        for col_num, value in enumerate(values, start=1):
            cell = ws.cell(row=row_num, column=col_num, value=value)
            cell.font = data_font
            cell.border = border
            cell.alignment = Alignment(vertical="center", wrap_text=(col_num == 10))
            if fill:
                cell.fill = fill

    last_col = get_column_letter(len(columns))
    ws.auto_filter.ref = f"A1:{last_col}1"

    return wb
