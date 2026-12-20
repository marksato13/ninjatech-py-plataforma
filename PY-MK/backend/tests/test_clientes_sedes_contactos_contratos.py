"""Sedes, contactos y servicios contratados de un cliente (T-72).

La capa de servicios (`clients/services/{site,contact,contract}_service.py`)
sustituyó la lógica repetida en los tres routers. Estas pruebas fijan los cinco
casos que antes respondían 500 o dejaban datos incoherentes. El aislamiento
entre organizaciones lo cubre `test_fuga_multitenant_clientes.py`.
"""

from uuid import uuid4

import pytest
from sqlalchemy import select

from app.db.models.audit_log import AuditLog
from app.db.models.service import Service
from tests.conftest import API


@pytest.fixture
def h(admin_token):
    return {"Authorization": f"Bearer {admin_token}"}


@pytest.fixture
def org_id(seed_data):
    return seed_data["org"].id


@pytest.fixture
def cliente(http_client, h, org_id):
    r = http_client.post(
        f"{API}/clients/",
        json={"company_name": f"Cliente T72 {uuid4().hex[:6]}", "organization_id": org_id},
        headers=h,
    )
    assert r.status_code == 201, r.text
    return r.json()["id"]


@pytest.fixture
def servicio(db, org_id):
    sufijo = uuid4().hex[:6]
    s = Service(organization_id=org_id, title=f"Servicio {sufijo}", slug=f"servicio-{sufijo}")
    db.add(s)
    db.commit()
    return s.id


# --- Sedes ------------------------------------------------------------------


def test_sede_con_estado_invalido_da_422_y_no_500(http_client, h, cliente):
    r = http_client.post(f"{API}/client-sites/", json={"client_id": cliente, "name": "Lima", "status": "cerrada"}, headers=h)
    assert r.status_code == 422
    assert "active" in r.json()["detail"]


def test_editar_sede_con_estado_invalido_da_422(http_client, h, cliente):
    sede = http_client.post(f"{API}/client-sites/", json={"client_id": cliente, "name": "Lima"}, headers=h).json()
    r = http_client.put(f"{API}/client-sites/{sede['id']}", json={"status": "zzz"}, headers=h)
    assert r.status_code == 422


@pytest.mark.parametrize("valor", [None, "", "   "])
def test_sede_sin_nombre_da_422(http_client, h, cliente, valor):
    sede = http_client.post(f"{API}/client-sites/", json={"client_id": cliente, "name": "Lima"}, headers=h).json()
    r = http_client.put(f"{API}/client-sites/{sede['id']}", json={"name": valor}, headers=h)
    assert r.status_code == 422
    r = http_client.post(f"{API}/client-sites/", json={"client_id": cliente, "name": valor or ""}, headers=h)
    assert r.status_code == 422


def test_sede_ciclo_completo_con_auditoria(http_client, h, cliente, db):
    sede = http_client.post(f"{API}/client-sites/", json={"client_id": cliente, "name": "Lima"}, headers=h)
    assert sede.status_code == 201
    sid = sede.json()["id"]
    r = http_client.put(f"{API}/client-sites/{sid}", json={"status": "inactive", "city": "Lima"}, headers=h)
    assert r.status_code == 200 and r.json()["status"] == "inactive" and r.json()["city"] == "Lima"
    assert http_client.delete(f"{API}/client-sites/{sid}", headers=h).status_code == 200
    acciones = set(db.scalars(select(AuditLog.action).where(AuditLog.entity_id == str(sid), AuditLog.entity_type == "client_sites")))
    assert {"client_site.created", "client_site.updated", "client_site.deleted"} <= acciones


# --- Contactos --------------------------------------------------------------


def test_un_solo_contacto_principal_por_cliente(http_client, h, cliente):
    a = http_client.post(f"{API}/client-contacts/", json={"client_id": cliente, "name": "Ana", "is_primary": True}, headers=h).json()
    b = http_client.post(f"{API}/client-contacts/", json={"client_id": cliente, "name": "Beto", "is_primary": True}, headers=h).json()

    def principales():
        lista = http_client.get(f"{API}/client-contacts/?client_id={cliente}", headers=h).json()
        return {c["id"] for c in lista if c["is_primary"]}

    assert principales() == {b["id"]}
    http_client.put(f"{API}/client-contacts/{a['id']}", json={"is_primary": True}, headers=h)
    assert principales() == {a["id"]}


def test_el_principal_de_otro_cliente_no_se_toca(http_client, h, cliente, org_id):
    otro = http_client.post(f"{API}/clients/", json={"company_name": f"Otro {uuid4().hex[:6]}", "organization_id": org_id}, headers=h).json()["id"]
    x = http_client.post(f"{API}/client-contacts/", json={"client_id": otro, "name": "X", "is_primary": True}, headers=h).json()
    http_client.post(f"{API}/client-contacts/", json={"client_id": cliente, "name": "Y", "is_primary": True}, headers=h)
    lista = http_client.get(f"{API}/client-contacts/?client_id={otro}", headers=h).json()
    assert [c["is_primary"] for c in lista if c["id"] == x["id"]] == [True]


def test_contacto_sin_nombre_da_422(http_client, h, cliente):
    c = http_client.post(f"{API}/client-contacts/", json={"client_id": cliente, "name": "Ana"}, headers=h).json()
    assert http_client.put(f"{API}/client-contacts/{c['id']}", json={"name": None}, headers=h).status_code == 422
    assert http_client.post(f"{API}/client-contacts/", json={"client_id": cliente, "name": "  "}, headers=h).status_code == 422


def test_principal_a_null_se_lee_como_falso(http_client, h, cliente):
    c = http_client.post(f"{API}/client-contacts/", json={"client_id": cliente, "name": "Ana", "is_primary": True}, headers=h).json()
    r = http_client.put(f"{API}/client-contacts/{c['id']}", json={"is_primary": None}, headers=h)
    assert r.status_code == 200 and r.json()["is_primary"] is False


# --- Servicios contratados ----------------------------------------------------


def test_contrato_con_fechas_invertidas_da_422(http_client, h, cliente, servicio):
    r = http_client.post(
        f"{API}/client-services/",
        json={"client_id": cliente, "service_id": servicio, "starts_at": "2026-12-31", "ends_at": "2026-01-01"},
        headers=h,
    )
    assert r.status_code == 422


def test_editar_solo_el_fin_se_compara_con_el_inicio_guardado(http_client, h, cliente, servicio):
    r = http_client.post(
        f"{API}/client-services/",
        json={"client_id": cliente, "service_id": servicio, "starts_at": "2026-06-01"},
        headers=h,
    )
    assert r.status_code == 201, r.text
    cid = r.json()["id"]
    assert http_client.patch(f"{API}/client-services/{cid}", json={"ends_at": "2026-05-01"}, headers=h).status_code == 422
    ok = http_client.patch(f"{API}/client-services/{cid}", json={"ends_at": "2026-12-31"}, headers=h)
    assert ok.status_code == 200 and ok.json()["ends_at"] == "2026-12-31"
    assert http_client.post(f"{API}/client-services/", json={"client_id": cliente, "service_id": servicio}, headers=h).status_code == 409
    assert http_client.delete(f"{API}/client-services/{cid}", headers=h).status_code == 204


# --- Cliente ----------------------------------------------------------------


def test_borrar_cliente_con_sedes_da_409_y_no_500(http_client, h, cliente):
    http_client.post(f"{API}/client-sites/", json={"client_id": cliente, "name": "Lima"}, headers=h)
    r = http_client.delete(f"{API}/clients/{cliente}", headers=h)
    assert r.status_code == 409
    # Nada se perdió: el cliente y su sede siguen ahí.
    assert any(c["id"] == cliente for c in http_client.get(f"{API}/clients/", headers=h).json())
    assert len(http_client.get(f"{API}/client-sites/?client_id={cliente}", headers=h).json()) == 1
