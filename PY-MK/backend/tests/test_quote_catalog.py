"""Bloque 04. Las ofertas se cotizan sin arrastrar datos privados ni reescribir lo enviado."""

from importlib import import_module

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect

from app.db.models.service import Service
from app.db.models.service_request import ServiceRequest
from tests.conftest import API
from tests.test_cotizacion_pdf import _texto
from tests.work_orders_util import Caso

pytestmark = pytest.mark.usefixtures("seed_data")


@pytest.fixture
def case(db, http_client):
    c = Caso(db, http_client)
    c.part = Service(organization_id=c.org, title="Correo", slug="mail")
    db.add(c.part)
    db.flush()
    c.offer = Service(organization_id=c.org, title="Fundador", slug="fundador", offer_details={
        "kind": "package", "components": [{"service_id": c.part.id, "quantity": 5, "unit": "cuentas",
                                           "duration_months": 12}],
        "private_repositories": [{"label": "Interno", "url": "https://github.com/example/private"}],
    })
    db.add(c.offer)
    db.flush()
    c.source = ServiceRequest(service_id=c.offer.id, client_id=c.cliente.id,
                              requester_name="Prueba", requester_email="demo@example.invalid")
    db.add(c.source)
    db.commit()
    c.payload = {"title": "Correo para negocio", "service_id": c.offer.id,
                 "service_request_id": c.source.id, "client_id": c.cliente.id}
    return c


def draft(c):
    created = c.post("/work-requests", c.admin, c.payload)
    assert created.status_code == 201, created.text
    rid = created.json()["id"]
    assert created.json()["service_request_id"] == c.source.id
    assert c.post(f"/work-requests/{rid}/status", c.admin, {"status": "reviewing"}).status_code == 200
    result = c.post(f"/work-requests/{rid}/quotes", c.admin, c.cotizacion(items=[]))
    assert result.status_code == 201, result.text
    return result.json()


def save(c, q, **kwargs):
    return c.h.put(f"{API}/quotes/{q['id']}?revision={q['review']['revision']}", headers=c.admin,
                   json=c.cotizacion(**kwargs))


def lines():
    return [{"kind": "labor", "billing": billing, "quantity": "1", "description": title, "unit_price": price}
            for billing, title, price in [("setup", "Instalación", "100"), ("renewal", "Renovación", "20"),
                                           ("optional", "Extra de prueba", "80")]]


def test_package_to_approved_order(case, db):
    c = case
    q = draft(c)
    path = f"/quotes/{q['id']}"
    assert q["catalog_snapshot"]["title"] == "Fundador" and len(q["items"]) == 1
    assert "12 meses" in q["items"][0]["description"] and float(q["items"][0]["quantity"]) == 5
    assert c.post(path + "/send", c.admin).status_code == 409
    assert save(c, q, items=lines()).status_code == 200
    sent = c.post(path + "/send", c.admin)
    assert sent.status_code == 200, sent.text
    assert [float(sent.json()[k]) for k in ("subtotal", "tax", "total")] == [120, 21.6, 141.6]
    c.offer.title, c.offer.active, c.part.title = "Otra oferta", False, "Otro título"
    db.commit()
    client = c.get(path, c.cli)
    assert client.json()["catalog_snapshot"] == q["catalog_snapshot"]
    assert all(word not in client.text for word in ("private", "github", "Interno", "Otra oferta"))
    assert c.get(path, c.cli_otro).status_code == 404
    pdf = _texto(c.get(path + "/pdf", c.cli).content)
    assert "Fundador" in pdf and "Opcional" in pdf and "Otro título" not in pdf and "private" not in pdf
    order = c.post(path + "/decision", c.cli, {"decision": "approved"}).json()["work_order_id"]
    items = c.get(f"/work-orders/{order}", c.admin).json()["items"]
    assert [i["description"] for i in items] == ["Instalación", "Renovación"]


def test_stale_draft_and_new_version(case, db):
    c = case
    q = save(c, draft(c), items=lines()).json()
    path = f"/quotes/{q['id']}"
    c.offer.title = "Fundador actualizado"
    db.commit()
    assert c.post(path + "/send", c.admin).status_code == 409
    refreshed = save(c, q, items=lines(), refresh_catalog=True).json()
    assert refreshed["catalog_snapshot"]["title"] == c.offer.title
    assert c.post(path + "/send", c.admin).status_code == 200
    newer = c.post(path + "/versions", c.admin).json()
    assert newer["items"] == refreshed["items"] and newer["total"] == refreshed["total"]
    assert newer["version"] == 2


def test_catalog_scope_and_exclusions(case, db):
    c = case
    for data, role, expected in [
        (c.payload, c.cli, 403), (dict(c.payload, client_id=c.otro.id), c.admin, 404),
        (dict(c.payload, service_id=c.part.id), c.admin, 404),
        (dict(c.payload, service_id=999999), c.admin, 404),
    ]:
        assert c.post("/work-requests", role, data).status_code == expected
    c.offer.active = False
    db.commit()
    assert c.post("/work-requests", c.admin, c.payload).status_code == 409
    c.offer.active = True
    db.commit()
    q = draft(c)
    assert c.post("/work-requests", c.admin, c.payload).status_code == 409
    assert save(c, q, items=lines()[-1:]).status_code == 200
    assert c.post(f"/quotes/{q['id']}/send", c.admin).status_code == 409


def test_migration_preserves_legacy_rows():
    migration = import_module("app.db.migrations.versions.20261229_03_comercial_ofertas")
    with create_engine("sqlite://").begin() as conn, Operations.context(MigrationContext.configure(conn)):
        for table in ("services", "service_requests", "work_requests", "quotes", "quote_items"):
            conn.exec_driver_sql(f"CREATE TABLE {table} (id INTEGER PRIMARY KEY)")
            conn.exec_driver_sql(f"INSERT INTO {table} VALUES (1)")
        migration.upgrade()
        assert conn.exec_driver_sql("SELECT billing FROM quote_items").scalar() == "standard"
        assert conn.exec_driver_sql("SELECT catalog_snapshot FROM quotes").one() == (None,)
        migration.downgrade()
        assert [col["name"] for col in inspect(conn).get_columns("work_requests")] == ["id"]
        assert conn.exec_driver_sql("SELECT id FROM work_requests").scalar() == 1
