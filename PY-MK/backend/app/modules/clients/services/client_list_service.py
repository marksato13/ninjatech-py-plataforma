"""Cartera de clientes: listado con las familias contratadas y exportación a Excel."""

from __future__ import annotations

import io
from datetime import timedelta

import openpyxl
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser
from app.common.modulos_persona import apagados
from app.core.time_utils import utcnow
from app.db.models.business_line import BusinessLine
from app.db.models.client_service import ClientService as Contract
from app.db.models.enums import RoleCode
from app.db.models.service import Service
from app.modules.clients.schemas import ClientRead
from app.modules.clients.services.client_service import ClientService


def export_clients_xlsx(db: Session, current_user: CurrentUser) -> tuple[io.BytesIO, str]:
    clients = ClientService(db, current_user).list()

    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Clientes"

    thin   = Side(style="thin", color="CBD5E1")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    h_fill = PatternFill("solid", fgColor="1E293B")
    h_font = Font(bold=True, color="F8FAFC", name="Calibri", size=11)
    d_font = Font(name="Calibri", size=10)
    a_fill = PatternFill("solid", fgColor="F1F5F9")

    columns = [
        ("ID", 6), ("Empresa", 28), ("Sector", 18), ("Tamaño", 12),
        ("Ciudad", 16), ("País", 14), ("Estado comercial", 16),
        ("Dispositivos", 12), ("Tickets abiertos", 14), ("Notas", 36),
    ]
    for i, (col_name, col_width) in enumerate(columns, 1):
        cell = ws.cell(row=1, column=i, value=col_name)
        cell.font = h_font; cell.fill = h_fill; cell.border = border
        cell.alignment = Alignment(horizontal="center", vertical="center")
        ws.column_dimensions[get_column_letter(i)].width = col_width

    ws.row_dimensions[1].height = 22
    ws.freeze_panes = "A2"

    for row_num, client in enumerate(clients, 2):
        fill = a_fill if row_num % 2 == 0 else None
        status_value = client.commercial_status.value if hasattr(client.commercial_status, "value") else str(client.commercial_status)
        values = [
            client.id,
            client.company_name,
            client.sector or "",
            client.size or "",
            client.city or "",
            client.country or "",
            status_value,
            getattr(client, "devices_count", 0),
            getattr(client, "open_tickets_count", 0),
            client.notes or "",
        ]
        for col_num, value in enumerate(values, 1):
            cell = ws.cell(row=row_num, column=col_num, value=value)
            cell.font = d_font; cell.border = border
            cell.alignment = Alignment(vertical="center")
            if fill:
                cell.fill = fill

    ws.auto_filter.ref = f"A1:{get_column_letter(len(columns))}1"

    buffer = io.BytesIO()
    wb.save(buffer)
    buffer.seek(0)
    filename = f"clientes_{utcnow().strftime('%Y%m%d_%H%M%S')}.xlsx"
    return buffer, filename


def list_clients(db: Session, current_user: CurrentUser) -> list[ClientRead]:
    clientes = ClientService(db, current_user).list()
    disabled = apagados(db, current_user)
    if "clients" in disabled:
        return [ClientRead(id=c.id, organization_id=c.organization_id, company_name=c.company_name, commercial_status="")
                for c in clientes]
    rows = [ClientRead.model_validate(item) for item in clientes]
    if not rows or "services" in disabled or current_user.role not in {RoleCode.ADMIN, RoleCode.SUPER_ADMIN}:
        return rows
    # Una sola consulta para la cartera visible. Dos contratos de una familia
    # no duplican el cliente. Los límites de vigencia se leen en fecha de Lima.
    today = (utcnow() - timedelta(hours=5)).date()
    organization = current_user.organization_id
    index = {row.id: [] for row in rows}
    families = db.execute(
        select(Contract.client_id, BusinessLine.family).select_from(Contract)
        .join(Service, Service.id == Contract.service_id)
        .outerjoin(BusinessLine, and_(BusinessLine.id == Service.line_id,
                                      BusinessLine.organization_id == organization))
        .where(Contract.client_id.in_(list(index)), Service.organization_id == organization,
               or_(Service.line_id.is_(None), BusinessLine.is_active.is_(True)),
               or_(Contract.starts_at.is_(None), Contract.starts_at <= today),
               or_(Contract.ends_at.is_(None), Contract.ends_at >= today))
        .distinct().order_by(Contract.client_id, BusinessLine.family)
    )
    for client_id, family in families:
        index[client_id].append(family)
    for row in rows:
        row.service_families = index[row.id]
    return rows
