"""Bloque 04. Las ofertas se cotizan sin arrastrar datos privados ni reescribir lo enviado."""

from importlib import import_module

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect

from app.db.models.enums import RoleCode
from app.db.models.organization import Organization
from app.db.models.project import Project
from app.db.models.service import Service
from app.db.models.service_request import ServiceRequest
from app.db.models.user_module_block import UserModuleBlock
from tests.conftest import API
from tests.test_cotizacion_pdf import _texto
from tests.work_orders_util import Caso, usuario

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
    detail = c.get(f"/work-orders/{order}", c.admin).json()
    assert detail["delivery_service_id"] == c.offer.id
    assert "delivery_service_id" not in c.get(f"/work-orders/{order}", c.cli).json()
    assigned = c.post(f"/work-orders/{order}/assign", c.admin, {"assigned_to": c.tec_u.id})
    assert assigned.status_code == 200, assigned.text
    assert c.get(f"/work-orders/{order}", c.tec).json().get("delivery_service_id") is None
    block = UserModuleBlock(user_id=c.admin_u.id, module="services", level="none")
    db.add(block)
    for module in ("services", "quotes", "projects"):
        block.module = module
        db.commit()
        restricted = c.get(f"/work-orders/{order}", c.admin)
        assert restricted.status_code == 200 and restricted.json()["delivery_service_id"] is None
    items = detail["items"]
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


def test_delivery_preserves_long_package_and_permissions(case, db):
    """Del paquete al expediente. La última partida también forma parte del contrato."""
    c = case
    quote = draft(c)
    first = quote["items"][0]
    items = [{"description": first["description"], "kind": first["kind"],
              "quantity": first["quantity"], "unit_price": "10", "billing": "setup"}]
    for i in range(1, 99):
        desc = f"Partida {i} ".ljust(300, "a")
        items.append({"description": desc, "kind": "labor", "billing": "standard",
                      "quantity": "1.25", "unit_price": "1"})
    items.append(lines()[-1])
    updated = save(c, quote, items=items)
    assert updated.status_code == 200, updated.text
    path = f"/quotes/{quote['id']}"
    sent = c.post(path + "/send", c.admin)
    assert sent.status_code == 200, sent.text
    # Un cambio de catálogo posterior no sustituye las condiciones aceptadas.
    c.offer.title = "Reemplazo"
    c.part.title = "Nuevo componente"
    db.commit()
    order = c.post(path + "/decision", c.cli, {"decision": "approved"})
    assert order.status_code == 200, order.text
    project = Project(organization_id=c.org, name="Entrega paquete", client_id=c.cliente.id, service_id=c.offer.id)
    other = Organization(name="Organización independiente", slug=f"externa-{c.org}")
    db.add_all([project, other])
    db.commit()
    link = f"/work-orders/{order.json()['work_order_id']}/projects"
    linked = c.h.patch(f"{API}{link}", headers=c.admin, json={"add": [project.id], "remove": []})
    assert linked.status_code == 200, linked.text
    delivery = f"{link}/{project.id}/delivery"
    response = c.get(delivery, c.admin)
    assert response.status_code == 200, response.text
    scope = response.json()["scope"]
    assert response.json()["service"] == "Fundador" and "12 meses" in scope
    assert scope.splitlines() == [f"5 × {first['description']}"] + [
        f"1.25 × {item['description']}" for item in items[1:-1]
    ]
    assert "Extra de prueba" not in scope and "github.com" not in response.text
    payload = {"revision": 0, "was_approved": False,
               "content": {"profile": "web", "artifact": "demo-06", "scope": scope}}
    _, partner = usuario(db, c.h, c.org, RoleCode.PARTNER)
    _, outside = usuario(db, c.h, other.id, RoleCode.SUPER_ADMIN)
    _, reviewer = usuario(db, c.h, c.org, RoleCode.SUPER_ADMIN)
    for headers, code in [(partner, 403), (c.cli, 403), (c.tec, 403), (outside, 404)]:
        assert c.get(delivery, headers).status_code == code
        assert c.post(delivery, headers, payload).status_code == code
        assert c.post(delivery + "/approve", headers, {"revision": 1}).status_code == code
    oversized = {**payload, "content": {**payload["content"], "scope": "x" * 32_001}}
    assert c.post(delivery, c.admin, oversized).status_code == 422
    result = c.post(delivery, c.admin, payload)
    assert result.status_code == 201, result.text
    stored = c.get(delivery, reviewer).json()
    assert stored["history"][0]["content"]["scope"] == scope
    assert stored["issues"] and not stored["can_approve"]
