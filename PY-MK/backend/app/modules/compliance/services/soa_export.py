"""24-P3 · requisito 28: la Declaración de Aplicabilidad en XLSX.

Es el formato en que se entrega a un cliente o a un auditor. Lee lo mismo que
`GET /compliance/soa`, con el mismo alcance, y deja constancia en auditoría de
quién la exportó y cuándo.
"""

from __future__ import annotations

import io
import json
import re
import unicodedata
from datetime import timedelta

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from sqlalchemy.orm import Session

from app.core.time_utils import utcnow
from app.modules.audit.services.audit_service import AuditService
from app.modules.compliance.services.soa_service import ComplianceService

APLICABILIDAD = {"applicable": "Aplica", "not_applicable": "No aplica"}
IMPLEMENTACION = {
    "not_implemented": "No implementado",
    "planned": "Planificado",
    "partial": "Parcial",
    "implemented": "Implementado",
}
CATEGORIA = {
    "Organizational": "Organizacional",
    "People": "Personas",
    "Physical": "Físico",
    "Technological": "Tecnológico",
}
COLUMNAS = [
    ("Código", 10), ("Categoría", 16), ("Control", 52), ("Aplicabilidad", 13),
    ("Justificación", 44), ("Implementación", 17), ("Madurez (0-5)", 13),
    ("Responsable", 24), ("Fecha objetivo", 14), ("Última actualización", 20),
]


def _slug(texto: str) -> str:
    plano = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-zA-Z0-9]+", "-", plano).strip("-").lower()[:40] or "cliente"


def exportar_soa(db: Session, current_user, client_id: int) -> tuple[bytes, str]:
    servicio = ComplianceService(db, current_user)
    cliente = servicio._client_or_404(client_id)
    resumen = servicio.soa_summary(client_id)
    ahora_lima = utcnow() - timedelta(hours=5)

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "SoA"

    fino = Side(style="thin", color="CBD5E1")
    borde = Border(left=fino, right=fino, top=fino, bottom=fino)
    cabecera = Font(bold=True, color="F8FAFC", name="Calibri", size=11)
    relleno = PatternFill("solid", fgColor="1E293B")
    alterno = PatternFill("solid", fgColor="F1F5F9")

    ws["A1"] = "Declaración de Aplicabilidad"
    ws["A1"].font = Font(bold=True, size=14)
    ws["A2"] = f"{cliente.company_name} · {resumen.framework}"
    ws["A3"] = (
        f"{resumen.implemented_controls} de {resumen.applicable_controls} controles aplicables implementados "
        f"({resumen.compliance_percentage:.1f} %). {resumen.total_controls} controles en total."
    )
    ws["A4"] = f"Generado el {ahora_lima:%d/%m/%Y %H:%M} (hora de Lima)."
    # El catálogo avisa en iso27001_2022.py de que sus títulos no salen del texto oficial.
    ws["A5"] = "Títulos del catálogo de la plataforma: verificar contra la norma oficial antes de una auditoría."
    for celda in ("A2", "A3", "A4", "A5"):
        ws[celda].font = Font(color="475569", size=10)

    fila_cabecera = 7
    for i, (nombre, ancho) in enumerate(COLUMNAS, 1):
        c = ws.cell(row=fila_cabecera, column=i, value=nombre)
        c.font, c.fill, c.border = cabecera, relleno, borde
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(i)].width = ancho
    ws.freeze_panes = ws.cell(row=fila_cabecera + 1, column=1)

    for n, ctrl in enumerate(resumen.controls, fila_cabecera + 1):
        actualizado = ctrl.updated_at - timedelta(hours=5) if ctrl.updated_at else None
        valores = [
            ctrl.code,
            CATEGORIA.get(ctrl.category, ctrl.category),
            ctrl.title,
            APLICABILIDAD.get(ctrl.applicability, ctrl.applicability),
            ctrl.justification or "",
            IMPLEMENTACION.get(ctrl.implementation_status, ctrl.implementation_status),
            ctrl.maturity_level,
            ctrl.responsible_user_name or "",
            ctrl.target_date.strftime("%d/%m/%Y") if ctrl.target_date else "",
            actualizado.strftime("%d/%m/%Y %H:%M") if actualizado else "",
        ]
        for col, valor in enumerate(valores, 1):
            c = ws.cell(row=n, column=col, value=valor)
            c.border = borde
            c.alignment = Alignment(vertical="top", wrap_text=col in (3, 5))
            if n % 2 == 0:
                c.fill = alterno
    ultima = fila_cabecera + len(resumen.controls)
    ws.auto_filter.ref = f"A{fila_cabecera}:{get_column_letter(len(COLUMNAS))}{ultima}"

    buffer = io.BytesIO()
    wb.save(buffer)
    AuditService(db).record(
        current_user.organization_id, "compliance.soa_exported", "clients", str(client_id), current_user.id,
        metadata_json=json.dumps({"formato": "xlsx", "controles": resumen.total_controls}),
    )
    return buffer.getvalue(), f"soa_{_slug(cliente.company_name)}_{ahora_lima:%Y%m%d}.xlsx"
