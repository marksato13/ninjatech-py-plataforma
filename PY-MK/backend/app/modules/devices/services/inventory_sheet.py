"""Inventario en Excel, con los mismos textos que la pantalla."""

from __future__ import annotations

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from app.db.models.device import Device
from app.modules.devices.services.device_rules import CLASIFICACIONES, CRITICIDADES, ESTADOS, TIPOS


def _cliente(d: Device) -> str:
    cliente = (d.site.client if d.site else None) or (d.integration.client if d.integration else None)
    return cliente.company_name if cliente else ""


# Título, ancho y valor de cada columna.
_COLUMNAS = [
    ("ID", 7, lambda d: d.id),
    ("Equipo", 22, lambda d: d.hostname),
    ("Tipo", 18, lambda d: TIPOS.get(d.device_type, d.device_type)),
    ("Cliente", 24, _cliente),
    ("Sede", 18, lambda d: d.site.name if d.site else None),
    ("Estado", 22, lambda d: ESTADOS.get(d.status, d.status)),
    ("Criticidad", 12, lambda d: CRITICIDADES.get(d.criticality, d.criticality)),
    ("Clasificación", 16, lambda d: CLASIFICACIONES.get(d.data_classification, d.data_classification)),
    ("Fabricante", 14, lambda d: d.vendor),
    ("Modelo", 16, lambda d: d.model),
    ("IP", 16, lambda d: d.ip_address),
    ("Número de serie", 18, lambda d: d.serial_number),
    ("Etiqueta de activo", 18, lambda d: d.asset_tag),
    ("Propietario", 20, lambda d: d.device_owner),
    ("Responsable", 22, lambda d: d.responsible_user.full_name if d.responsible_user else None),
    ("Garantía hasta", 15, lambda d: d.warranty_expires_at.strftime("%d/%m/%Y") if d.warranty_expires_at else None),
    ("Consola", 22, lambda d: d.integration.name if d.integration else None),
    ("Última vista (UTC)", 20, lambda d: d.last_seen_at.strftime("%d/%m/%Y %H:%M") if d.last_seen_at else None),
]


def tipo_portal(device_type: str | None) -> str:
    """Los tipos agrupados como los nombra el portal del cliente (`typeKey` en la web)."""
    valor = (device_type or "").lower()
    if "firewall" in valor:
        return "Firewall"
    if "server" in valor:
        return "Servidor"
    if "switch" in valor:
        return "Switch"
    if "endpoint" in valor or "pc" in valor or "laptop" in valor:
        return "Equipo de usuario"
    if "printer" in valor:
        return "Impresora"
    return device_type or "Otro"


# D-30 · lo que ve el cliente en la tabla de su inventario, ni una columna más.
COLUMNAS_CLIENTE = [
    ("Nombre del equipo", 28, lambda d: d.hostname),
    ("Tipo", 18, lambda d: tipo_portal(d.device_type)),
    ("Marca", 16, lambda d: d.vendor),
    ("Modelo", 18, lambda d: d.model),
    ("Estado", 22, lambda d: ESTADOS.get(d.status, d.status)),
]


def build_devices_workbook(devices: list[Device], columnas=None) -> openpyxl.Workbook:
    columnas = columnas or _COLUMNAS
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Inventario"

    lado = Side(style="thin", color="CBD5E1")
    borde = Border(left=lado, right=lado, top=lado, bottom=lado)
    alterna = PatternFill("solid", fgColor="F1F5F9")

    for col, (titulo, ancho, _) in enumerate(columnas, start=1):
        celda = ws.cell(row=1, column=col, value=titulo)
        celda.font = Font(bold=True, color="F8FAFC", name="Calibri", size=11)
        celda.fill = PatternFill("solid", fgColor="1E293B")
        celda.border = borde
        celda.alignment = Alignment(horizontal="center", vertical="center")
        ws.column_dimensions[get_column_letter(col)].width = ancho

    ws.row_dimensions[1].height = 22
    ws.freeze_panes = "A2"

    for fila, equipo in enumerate(devices, start=2):
        for col, (_, _, valor) in enumerate(columnas, start=1):
            celda = ws.cell(row=fila, column=col, value=valor(equipo) or "")
            if isinstance(celda.value, str):
                celda.data_type = "s"  # Un nombre que empieza por «=» es texto, no una fórmula.
            celda.font = Font(name="Calibri", size=10)
            celda.border = borde
            celda.alignment = Alignment(vertical="center")
            if fila % 2 == 0:
                celda.fill = alterna

    ws.auto_filter.ref = f"A1:{get_column_letter(len(columnas))}1"
    return wb
