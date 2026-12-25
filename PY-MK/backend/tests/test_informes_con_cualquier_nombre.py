"""Un nombre de cliente con símbolos no puede impedir descargar sus informes."""

from datetime import datetime

import pytest

from app.common.nombre_archivo import nombre_archivo
from app.db.models.client import Client
from app.db.models.integration import Integration
from app.db.models.security_review import SecurityReview
from app.modules.audit.services.audit_log_service import _build_pdf

API = "/api/v1"
RAROS = ["Clínica Pérez – Ñaña €", "Red <b> Norte", "</para>", 'Comillas "dobles"\nEstudio & Cía']


@pytest.mark.parametrize("nombre", RAROS)
def test_los_informes_se_descargan(db, http_client, admin_token, seed_data, nombre):
    org = seed_data["org"].id
    cliente = Client(organization_id=org, company_name=nombre, sector=nombre)
    db.add(cliente)
    db.flush()
    consola = Integration(organization_id=org, client_id=cliente.id, connector_type="Wazuh",
                          name=nombre, base_url="https://wazuh.example.test")
    db.add(consola)
    db.flush()
    revision = SecurityReview(organization_id=org, client_id=cliente.id, integration_id=consola.id,
                              notes=nombre, scheduled_at=datetime(2026, 12, 24))
    db.add(revision)
    db.commit()
    for ruta, params in (
        ("/reports/consolidated-pdf", {"client_id": cliente.id}),
        ("/reports/consolidated-xlsx", {"client_id": cliente.id}),
        (f"/security-reviews/{revision.id}/pdf", {}),
        ("/devices/topology/export/pdf", {"client_id": cliente.id}),
    ):
        res = http_client.get(f"{API}{ruta}", params=params, headers={"Authorization": f"Bearer {admin_token}"})
        assert res.status_code == 200, f"{ruta}: {res.text}"
        assert res.headers["content-disposition"].isascii()


@pytest.mark.parametrize("nombre", RAROS)
def test_el_registro_de_auditoria_se_exporta(nombre):
    assert _build_pdf([(nombre, nombre, nombre, nombre)]).getvalue().startswith(b"%PDF")


def test_el_nombre_del_archivo_se_sigue_leyendo():
    assert nombre_archivo("Clínica Pérez – Ñaña €") == "Clinica_Perez_Nana"
    assert nombre_archivo("a/../b\"\r\nX: y") == "a_.._b_X_y"
