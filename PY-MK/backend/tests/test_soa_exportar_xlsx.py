"""24-P3 · requisito 28: exportar la Declaración de Aplicabilidad a XLSX."""

from __future__ import annotations

import io

import openpyxl
import pytest
from sqlalchemy import select

from app.db.models.audit_log import AuditLog
from app.db.models.enums import RoleCode
from app.db.models.project_member import ProjectMember
from tests.test_compliance_soa import _auth, _client, _framework_and_first_control
from tests.test_modulos_por_persona import _escenario
from tests.conftest import API

pytestmark = pytest.mark.usefixtures("_seeded_catalog")
from tests.test_compliance_soa import _seeded_catalog  # noqa: E402,F401  (fixture)


def _hoja(contenido: bytes):
    return openpyxl.load_workbook(io.BytesIO(contenido)).active


def test_exporta_los_93_controles_con_su_estado(db, http_client, admin_token, seed_data):
    cliente = _client(db, seed_data["org"].id, "soa-xlsx")
    _, control = _framework_and_first_control(db)
    http_client.put(
        f"{API}/compliance/controls/{control.id}?client_id={cliente.id}",
        headers=_auth(admin_token),
        json={"implementation_status": "implemented", "maturity_level": 3},
    )
    r = http_client.get(f"{API}/compliance/soa/export-xlsx?client_id={cliente.id}", headers=_auth(admin_token))
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("application/vnd.openxmlformats")
    assert "attachment;" in r.headers["content-disposition"] and ".xlsx" in r.headers["content-disposition"]

    ws = _hoja(r.content)
    assert ws["A1"].value == "Declaración de Aplicabilidad"
    assert cliente.company_name in ws["A2"].value
    assert "1 de 93" in ws["A3"].value
    filas = [f for f in ws.iter_rows(min_row=8, values_only=True) if f[0]]
    assert len(filas) == 93
    primera = next(f for f in filas if f[0] == control.code)
    assert primera[5] == "Implementado" and primera[6] == 3

    log = db.scalar(select(AuditLog).where(AuditLog.action == "compliance.soa_exported", AuditLog.entity_id == str(cliente.id)))
    assert log is not None


def test_cliente_de_otra_organizacion_da_404(db, http_client, admin_token):
    otra = _escenario(db)
    r = http_client.get(f"{API}/compliance/soa/export-xlsx?client_id={otra.c}", headers=_auth(admin_token))
    assert r.status_code == 404



def test_alcance_del_colaborador(db, http_client):
    e = _escenario(db)
    h = e.h[RoleCode.COLLABORATOR]
    assert http_client.get(f"{API}/compliance/soa/export-xlsx?client_id={e.c}", headers=h).status_code == 404
    db.add(ProjectMember(project_id=e.p, user_id=e.u[RoleCode.COLLABORATOR]))
    db.commit()
    assert http_client.get(f"{API}/compliance/soa/export-xlsx?client_id={e.c}", headers=h).status_code == 200


def test_el_portal_no_exporta(db, http_client):
    e = _escenario(db)
    r = http_client.get(f"{API}/compliance/soa/export-xlsx?client_id={e.c}", headers=e.h[RoleCode.CLIENT])
    assert r.status_code == 403


def test_responsable_de_otra_organizacion_da_404(db, http_client, admin_token, seed_data):
    otra = _escenario(db)
    cliente = _client(db, seed_data["org"].id, "soa-resp")
    _, control = _framework_and_first_control(db)
    r = http_client.put(
        f"{API}/compliance/controls/{control.id}?client_id={cliente.id}",
        headers=_auth(admin_token),
        json={"responsible_user_id": otra.u[RoleCode.ADMIN]},
    )
    assert r.status_code == 404
