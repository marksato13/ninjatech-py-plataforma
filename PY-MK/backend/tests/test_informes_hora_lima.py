"""Los informes que recibe el cliente dan la hora de Lima y nombran los campos en castellano.

A las 21:00 de Lima ya son las 02:00 del día siguiente en UTC: es la hora que más se equivoca.
"""
import base64
import io
import re
import zlib
from datetime import datetime

import pytest
from openpyxl import load_workbook

from app.db.models.client import Client
from app.db.models.device import Device
from app.db.models.enums import TicketPriority
from app.db.models.integration import Integration
from app.db.models.security_review import SecurityReview
from app.db.models.support_ticket import SupportTicket
from app.modules.reports.services import hora_lima

API = "/api/v1"
# Viernes 25/12/2026 a las 21:00 en Lima.
AHORA_UTC = datetime(2026, 12, 26, 2, 0)


def _texto(pdf: bytes) -> str:
    """Texto de todas las páginas. ReportLab comprime (ASCII85 + Flate) y parte las cadenas en trozos."""
    assert pdf.startswith(b"%PDF-")
    trozos = []
    for cuerpo in re.findall(rb"stream\r?\n(.*?)endstream", pdf, re.S):
        datos = zlib.decompress(base64.a85decode(b"<~" + cuerpo.strip(), adobe=True))
        trozos.append(" ".join(re.findall(r"\((.*?)(?<!\\)\) Tj", datos.decode("latin-1"))))
    return " ".join(trozos).replace("\\(", "(").replace("\\)", ")")


@pytest.fixture
def cerca_de_medianoche(monkeypatch):
    monkeypatch.setattr(hora_lima, "utcnow", lambda: AHORA_UTC)


@pytest.fixture
def cliente(db, seed_data):
    org = seed_data["org"].id
    cliente = Client(organization_id=org, company_name="Clínica Inventada", sector="Salud")
    db.add(cliente)
    db.flush()
    consola = Integration(organization_id=org, client_id=cliente.id, connector_type="Wazuh",
                          name="Consola inventada", base_url="https://wazuh.example.test")
    db.add(consola)
    db.flush()
    db.add(Device(organization_id=org, integration_id=consola.id, hostname="fw-inventado-01",
                  vendor="Fabricante Ficticio", ip_address="192.0.2.10", status="online"))
    # Abierto el 25/12 a las 22:30 en Lima, cerrado el 26/12 a las 08:15 en Lima.
    db.add(SupportTicket(organization_id=org, client_id=cliente.id, title="Ticket inventado",
                         priority=TicketPriority.HIGH, opened_at=datetime(2026, 12, 26, 3, 30),
                         closed_at=datetime(2026, 12, 26, 13, 15)))
    revision = SecurityReview(organization_id=org, client_id=cliente.id, integration_id=consola.id,
                              notes="Revisión inventada", scheduled_at=datetime(2026, 12, 24, 10, 0))
    db.add(revision)
    db.commit()
    return cliente, revision


def _bajar(http_client, admin_token, ruta, params=None):
    res = http_client.get(f"{API}{ruta}", params=params or {}, headers={"Authorization": f"Bearer {admin_token}"})
    assert res.status_code == 200, res.text
    return res


def test_la_hora_de_lima_se_resta_de_utc(cerca_de_medianoche):
    assert hora_lima.ahora_en_lima() == datetime(2026, 12, 25, 21, 0)
    assert hora_lima.en_lima(datetime(2026, 1, 1, 4, 59)) == datetime(2025, 12, 31, 23, 59)
    assert hora_lima.generado_en_lima() == "25/12/2026 21:00 (hora de Lima)"


def test_el_pdf_consolidado_da_la_hora_de_lima_y_nombres_claros(http_client, admin_token, cliente, cerca_de_medianoche):
    res = _bajar(http_client, admin_token, "/reports/consolidated-pdf", {"client_id": cliente[0].id})
    assert "informe_consolidado_Clinica_Inventada_20261225.pdf" in res.headers["content-disposition"]
    texto = _texto(res.content)
    assert "25/12/2026 21:00 (hora de Lima)" in texto
    assert "UTC" not in texto
    assert "Nombre del equipo" in texto and "Fabricante" in texto
    assert "Hostname" not in texto and "Vendor" not in texto
    # El ticket abrió el 25/12 en Lima aunque en UTC ya fuera 26/12.
    assert "2026-12-25" in texto


def test_el_excel_consolidado_da_la_hora_de_lima_y_nombres_claros(http_client, admin_token, cliente, cerca_de_medianoche):
    res = _bajar(http_client, admin_token, "/reports/consolidated-xlsx", {"client_id": cliente[0].id})
    assert "informe_consolidado_Clinica_Inventada_20261225.xlsx" in res.headers["content-disposition"]
    libro = load_workbook(io.BytesIO(res.content))
    celdas = [str(c) for hoja in libro.worksheets for fila in hoja.iter_rows(values_only=True) for c in fila if c is not None]
    assert "25/12/2026 21:00 (hora de Lima)" in celdas
    assert not any("UTC" in c for c in celdas)

    for hoja in ("Revisiones", "Hallazgos", "Tickets", "Inventario"):
        cabecera = [c.value for c in libro[hoja][1]]
        assert cabecera[0] == "ID" and None not in cabecera, f"{hoja}: los títulos tienen que ir en la primera fila"
    inventario = [c.value for c in libro["Inventario"][1]]
    assert "Nombre del equipo" in inventario and "Fabricante" in inventario
    assert "Hostname" not in inventario and "Vendor" not in inventario

    tickets = libro["Tickets"]
    cabecera = [c.value for c in tickets[1]]
    fila = [c.value for c in tickets[2]]
    assert fila[cabecera.index("Apertura (hora de Lima)")] == "2026-12-25 22:30"
    assert fila[cabecera.index("Cierre (hora de Lima)")] == "2026-12-26 08:15"


def test_el_pdf_de_revision_da_la_hora_de_lima(http_client, admin_token, cliente, cerca_de_medianoche):
    res = _bajar(http_client, admin_token, f"/security-reviews/{cliente[1].id}/pdf")
    texto = _texto(res.content)
    assert "25/12/2026 21:00 (hora de Lima)" in texto
    assert "UTC" not in texto
