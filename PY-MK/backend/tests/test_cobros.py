"""Cobros reúne los pagos de todos los proyectos de la organización.

- Solo super admin y admin con Proyectos. El colaborador y el cliente reciben 403.
- Un admin limitado a unas líneas ve los de sus proyectos.
- El vencimiento se cuenta con el día de Lima.
"""

from __future__ import annotations

from datetime import date, datetime
from uuid import uuid4

import pytest

from app.db.models.client import Client
from app.db.models.organization import Organization
from app.db.models.project import Project
from app.modules.payments import service
from tests.conftest import API
from tests.test_accesos_niveles import _niveles
from tests.test_ficha_comercial_del_cliente import _hito
from tests.test_filtro_por_linea import e as lineas  # noqa: F401
from tests.test_modulos_por_persona import AD, CL, CO, SA, _escenario

pytestmark = pytest.mark.usefixtures("seed_data")


@pytest.fixture
def e(db):
    return _escenario(db)


def _cobros(c, h):
    return c.get(f"{API}/payment-milestones", headers=h)


def test_reune_los_de_todos_los_clientes_y_solo_de_su_organizacion(http_client, db, e):
    x = uuid4().hex[:6]
    otra = Organization(name=f"Otra {x}", slug=f"otra-{x}")
    cliente = Client(organization_id=e.org, company_name="Otra empresa")
    db.add_all([otra, cliente])
    db.flush()
    suyo = Project(organization_id=e.org, client_id=cliente.id, name="Segundo")
    interno = Project(organization_id=e.org, name="Sin cliente")
    ajeno = Project(organization_id=otra.id, name="AJENO")
    db.add_all([suyo, interno, ajeno])
    db.flush()
    _hito(db, e.org, interno.id, title="Interno")
    _hito(db, e.org, suyo.id, title="Tarde", due_date=date(2030, 2, 1))
    _hito(db, e.org, e.p, title="Pronto", due_date=date(2030, 1, 1))
    _hito(db, otra.id, ajeno.id, title="AJENO")
    db.commit()

    for rol in (SA, AD):
        r = _cobros(http_client, e.h[rol])
        assert r.status_code == 200, r.text
        filas = [(h["title"], h["project_name"], h["client_name"], h["client_id"]) for h in r.json()["milestones"]]
        assert filas[0][0] == "Pronto" and filas[0][3] == e.c
        assert filas[1:] == [("Tarde", "Segundo", "Otra empresa", cliente.id), ("Interno", "Sin cliente", None, None)]


def test_colaborador_y_cliente_no_los_ven(http_client, e):
    for rol in (CO, CL):
        assert _cobros(http_client, e.h[rol]).status_code == 403


def test_sigue_el_permiso_de_proyectos_y_su_menu(http_client, e):
    def menu():
        return "/dashboard/cobros" in http_client.get(f"{API}/navigation/me", headers=e.h[AD]).json()["blocked"]

    assert not menu()
    assert _niveles(http_client, e, AD, modules={"projects": "none"}).status_code == 200
    assert _cobros(http_client, e.h[AD]).status_code == 403 and menu()
    assert _niveles(http_client, e, AD, modules={"projects": "read"}).status_code == 200
    assert _cobros(http_client, e.h[AD]).status_code == 200 and not menu()


def test_un_admin_por_linea_solo_ve_los_de_sus_proyectos(http_client, db, lineas):  # noqa: F811
    e = lineas
    oculto = Project(organization_id=e.org, client_id=e.m_dev.cliente, name="OCULTO de seguridad", line_id=e.sec)
    db.add(oculto)
    db.flush()
    _hito(db, e.org, oculto.id, title="OCULTO hito")
    db.commit()
    limitada = _cobros(http_client, e.h["dev"])
    assert limitada.status_code == 200 and limitada.json()["milestones"] and "OCULTO" not in limitada.text
    assert "OCULTO hito" in _cobros(http_client, e.h["sup"]).text


def test_vence_con_el_dia_de_lima(http_client, db, e, monkeypatch):
    class Noche(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime.fromisoformat("2030-01-02T01:00:00+00:00").astimezone(tz)

    monkeypatch.setattr(service, "datetime", Noche)
    _hito(db, e.org, e.p, title="Ayer", due_date=date(2029, 12, 31))
    _hito(db, e.org, e.p, title="Hoy", due_date=date(2030, 1, 1))
    db.commit()
    vencidos = {h["title"]: h["overdue"] for h in _cobros(http_client, e.h[AD]).json()["milestones"]}
    assert vencidos == {"Ayer": True, "Hoy": False}
