"""La ficha del cliente reúne sus cotizaciones y los pagos de todos sus proyectos.

- Pagos: solo super admin y admin con Clientes y Proyectos. El colaborador y el cliente reciben 403.
- Un admin limitado a unas líneas ve los pagos de los proyectos de esas líneas.
- Un cliente de otra organización o inexistente responde 404.
- `client_id` en cotizaciones y solicitudes reduce el listado, nunca lo amplía.
"""

from __future__ import annotations

from uuid import uuid4

import pytest

from app.db.models.organization import Organization
from app.db.models.client import Client
from app.db.models.payment_milestone import PaymentMilestone
from app.db.models.project import Project
from tests.conftest import API
from tests.test_accesos_niveles import _niveles
from tests.test_filtro_por_linea import e as lineas  # noqa: F401
from tests.test_modulos_por_persona import AD, CL, CO, SA, _escenario
from tests.work_orders_util import Caso

pytestmark = pytest.mark.usefixtures("seed_data")


@pytest.fixture
def e(db):
    return _escenario(db)


def _pagos(c, client_id, h):
    return c.get(f"{API}/payment-milestones/clients/{client_id}", headers=h)


def _hito(db, org, project_id, **campos):
    datos = {"title": "Anticipo", "amount": 100, "currency": "PEN", "status": "pending", **campos}
    db.add(PaymentMilestone(organization_id=org, project_id=project_id, **datos))


def test_reune_los_pagos_de_todos_sus_proyectos(http_client, db, e):
    segundo = Project(organization_id=e.org, client_id=e.c, name="Segundo proyecto")
    otro_cliente = Client(organization_id=e.org, company_name="Otra empresa")
    db.add_all([segundo, otro_cliente])
    db.flush()
    ajeno = Project(organization_id=e.org, client_id=otro_cliente.id, name="De otra empresa")
    db.add(ajeno)
    db.flush()
    _hito(db, e.org, e.p, title="Anticipo", amount=1500, status="paid")
    _hito(db, e.org, segundo.id, title="Cierre", amount="250.50")
    _hito(db, e.org, segundo.id, title="Licencias", amount=200, currency="USD", status="invoiced")
    _hito(db, e.org, ajeno.id, title="No es suyo", amount=9999)
    db.commit()

    for rol in (SA, AD):
        r = _pagos(http_client, e.c, e.h[rol])
        assert r.status_code == 200, r.text
        vista = r.json()
        assert {(h["title"], h["project_name"]) for h in vista["milestones"]} == {
            ("Anticipo", "Proyecto"), ("Cierre", "Segundo proyecto"), ("Licencias", "Segundo proyecto")}
        totales = {t["currency"]: (float(t["total"]), float(t["paid"]), float(t["pending"])) for t in vista["totals"]}
        assert totales == {"PEN": (1750.5, 1500, 250.5), "USD": (200, 0, 200)}


def test_sin_pagos_responde_vacio(http_client, e):
    assert _pagos(http_client, e.c, e.h[AD]).json() == {"client_id": e.c, "milestones": [], "totals": []}


def test_colaborador_y_cliente_no_los_ven(http_client, e):
    for rol in (CO, CL):
        assert _pagos(http_client, e.c, e.h[rol]).status_code == 403


@pytest.mark.parametrize("modulo", ["clients", "projects"])
def test_exige_los_dos_modulos(http_client, e, modulo):
    assert _niveles(http_client, e, AD, modules={modulo: "none"}).status_code == 200
    assert _pagos(http_client, e.c, e.h[AD]).status_code == 403
    assert _niveles(http_client, e, AD, modules={modulo: "read"}).status_code == 200
    assert _pagos(http_client, e.c, e.h[AD]).status_code == 200


def test_cliente_de_otra_organizacion_es_404(http_client, db, e):
    x = uuid4().hex[:6]
    otra = Organization(name=f"Otra {x}", slug=f"otra-{x}")
    db.add(otra)
    db.flush()
    ajeno = Client(organization_id=otra.id, company_name="Ajeno")
    db.add(ajeno)
    db.commit()
    for client_id in (ajeno.id, 999999):
        assert _pagos(http_client, client_id, e.h[SA]).status_code == 404


def test_un_admin_por_linea_solo_ve_los_de_sus_proyectos(http_client, db, lineas):  # noqa: F811
    e, cliente = lineas, lineas.m_dev.cliente
    oculto = Project(organization_id=e.org, client_id=cliente, name="OCULTO de seguridad", line_id=e.sec)
    db.add(oculto)
    db.flush()
    _hito(db, e.org, oculto.id, title="OCULTO hito", amount=5000)
    db.commit()

    limitada = _pagos(http_client, cliente, e.h["dev"])
    assert limitada.status_code == 200 and "OCULTO" not in limitada.text
    assert float(limitada.json()["totals"][0]["pending"]) == 1234
    assert "OCULTO hito" in _pagos(http_client, cliente, e.h["sup"]).text
    assert _pagos(http_client, e.m_sec.cliente, e.h["dev"]).status_code == 404


def test_cotizaciones_y_solicitudes_por_cliente(http_client, db):
    c = Caso(db, http_client)
    rid, qid = c.enviada()
    for ruta, propio in (("/quotes", qid), ("/work-requests", rid)):
        de_a, de_b = (f"{ruta}?client_id={i}" for i in (c.cliente.id, c.otro.id))
        assert [x["id"] for x in c.get(de_a, c.admin).json()] == [propio]
        assert c.get(de_b, c.admin).json() == []
        # El portal sigue limitado a su empresa aunque pida otra.
        assert [x["id"] for x in c.get(de_a, c.cli).json()] == [propio]
        assert c.get(de_a, c.cli_otro).json() == c.get(de_b, c.cli).json() == []
        assert c.get(de_a, c.tec).status_code == 403
