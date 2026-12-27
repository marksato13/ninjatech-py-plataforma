"""D-41: el buscador general solo devuelve lo que la persona ya puede abrir.

Se prueba por rol y con otra organización. El buscador no da totales: ni siquiera
el número de resultados puede delatar algo ajeno.
"""

from __future__ import annotations

import pytest

from app.db.models.project import Project
from app.db.models.user_module_block import UserModuleBlock
from tests.conftest import API
from tests.work_orders_util import Caso

pytestmark = pytest.mark.usefixtures("seed_data")
TERMINO = "zafiro"


def _proyecto(db, org, cliente, nombre):
    p = Project(organization_id=org, client_id=cliente, name=nombre)
    db.add(p)
    db.flush()
    return p.id


def _ticket(c, quien, titulo):
    r = c.post("/support-tickets/", quien, {"client_id": 0, "title": titulo, "priority": "medium"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _orden(c, quien_pide, titulo):
    """Una solicitud con ese título, cotizada, enviada y aprobada: deja cotización y orden."""
    r = c.post("/work-requests", quien_pide, {"title": titulo, "site_id": c.sede.id if quien_pide is c.cli else c.sede_otra.id})
    assert r.status_code == 201, r.text
    rid = r.json()["id"]
    assert c.post(f"/work-requests/{rid}/status", c.admin, {"status": "reviewing"}).status_code == 200
    qid = c.post(f"/work-requests/{rid}/quotes", c.admin, c.cotizacion()).json()["id"]
    assert c.post(f"/quotes/{qid}/send", c.admin).status_code == 200
    r = c.post(f"/quotes/{qid}/decision", quien_pide, {"decision": "approved"})
    assert r.status_code == 200, r.text
    return qid, r.json()["work_order_id"]


@pytest.fixture
def c(db, http_client):
    caso = Caso(db, http_client)
    caso.cliente.company_name = "Zafiro Comercial"
    caso.otro.company_name = "Zafiro Industrial"
    caso.p_a = _proyecto(db, caso.org, caso.cliente.id, "Web Zafiro A")
    caso.p_b = _proyecto(db, caso.org, caso.otro.id, "Web Zafiro B")
    db.commit()
    caso.t_a = _ticket(caso, caso.cli, "Zafiro caído en la sede A")
    caso.t_b = _ticket(caso, caso.cli_otro, "Zafiro caído en la sede B")
    caso.q_a, caso.o_a = _orden(caso, caso.cli, "Zafiro: cambiar router A")
    caso.q_b, caso.o_b = _orden(caso, caso.cli_otro, "Zafiro: cambiar router B")
    # Un borrador: el equipo lo ve, el cliente no.
    rid = caso.post("/work-requests", caso.cli, {"title": "Zafiro borrador", "site_id": caso.sede.id}).json()["id"]
    caso.post(f"/work-requests/{rid}/status", caso.admin, {"status": "reviewing"})
    caso.q_borrador = caso.post(f"/work-requests/{rid}/quotes", caso.admin, caso.cotizacion()).json()["id"]
    assert caso.post(f"/work-orders/{caso.o_a}/assign", caso.admin, {"assigned_to": caso.tec_u.id}).status_code == 200
    # La misma palabra en otra organización.
    caso.ajena = Caso(db, http_client)
    caso.ajena.cliente.company_name = "Zafiro Ajeno"
    _proyecto(db, caso.ajena.org, caso.ajena.cliente.id, "Web Zafiro ajena")
    db.commit()
    _ticket(caso.ajena, caso.ajena.cli, "Zafiro ajeno")
    _orden(caso.ajena, caso.ajena.cli, "Zafiro ajeno")
    return caso


def _buscar(c, quien, q=TERMINO):
    r = c.h.get(f"{API}/search", params={"q": q}, headers=quien)
    assert r.status_code == 200, r.text
    return r.json()


def _ids(resp, tipo):
    return sorted(x["id"] for x in resp["results"] if x["type"] == tipo)


def test_la_gerencia_encuentra_lo_de_su_organizacion_y_nada_ajeno(c):
    r = _buscar(c, c.admin)
    assert set(r) == {"results"}  # sin totales
    assert _ids(r, "client") == sorted([c.cliente.id, c.otro.id])
    assert _ids(r, "project") == sorted([c.p_a, c.p_b])
    assert _ids(r, "ticket") == sorted([c.t_a, c.t_b])
    assert _ids(r, "work_order") == sorted([c.o_a, c.o_b])
    assert _ids(r, "quote") == sorted([c.q_a, c.q_b, c.q_borrador])
    assert "ajen" not in str(r).lower()
    assert all(x["href"].startswith("/dashboard/") for x in r["results"])


def test_el_cliente_solo_encuentra_lo_suyo_y_nunca_borradores(c):
    r = _buscar(c, c.cli)
    assert _ids(r, "client") == []
    assert _ids(r, "ticket") == [c.t_a]
    assert _ids(r, "work_order") == [c.o_a]
    assert _ids(r, "quote") == [c.q_a]
    assert c.p_b not in _ids(r, "project")
    assert "Industrial" not in str(r) and "sede B" not in str(r) and "router B" not in str(r)
    assert all(x["href"].startswith("/portal/") for x in r["results"])


def test_el_tecnico_solo_encuentra_sus_ordenes_y_nunca_cotizaciones(c):
    r = _buscar(c, c.tec)
    assert _ids(r, "work_order") == [c.o_a]
    assert _ids(r, "quote") == []
    assert _buscar(c, c.tec2)["results"] == [] or _ids(_buscar(c, c.tec2), "work_order") == []


def test_cada_resultado_es_algo_que_su_listado_ya_le_muestra(c):
    listados = {"client": "/clients/", "project": "/projects/", "ticket": "/support-tickets/",
                "work_order": "/work-orders", "quote": "/quotes"}
    for quien in (c.admin, c.cli, c.cli_otro, c.tec):
        r = _buscar(c, quien)
        for tipo, ruta in listados.items():
            encontrados = _ids(r, tipo)
            if not encontrados:
                continue
            lista = c.h.get(f"{API}{ruta}", headers=quien)
            assert lista.status_code == 200, (tipo, lista.status_code)
            assert set(encontrados) <= {x["id"] for x in lista.json()}, tipo


def test_un_modulo_apagado_no_aporta_resultados(db, c):
    db.add(UserModuleBlock(user_id=c.admin_u.id, module="tickets"))
    db.add(UserModuleBlock(user_id=c.admin_u.id, module="clients"))
    db.commit()
    r = _buscar(c, c.admin)
    assert _ids(r, "ticket") == [] and _ids(r, "client") == []
    assert _ids(r, "project") == sorted([c.p_a, c.p_b])


def test_limita_resultados_por_tipo_y_no_distingue_tildes(db, c):
    for n in range(8):
        _proyecto(db, c.org, c.cliente.id, f"Zafíro extra {n}")
    db.commit()
    r = _buscar(c, c.admin, "ZAFIRO")
    assert len(_ids(r, "project")) == 5
    assert _ids(_buscar(c, c.admin, "zafíro"), "project")


@pytest.mark.parametrize("q", ["", "z", "x" * 101])
def test_una_busqueda_demasiado_corta_o_larga_se_rechaza(c, q):
    assert c.h.get(f"{API}/search", params={"q": q}, headers=c.admin).status_code == 422


def test_el_aliado_no_usa_el_buscador(db, c):
    from app.common.rate_limit import reset_all
    from app.db.models.enums import RoleCode
    from tests.work_orders_util import usuario

    reset_all()  # dos organizaciones ya gastaron los inicios de sesión de la prueba
    _, aliado = usuario(db, c.h, c.org, RoleCode.PARTNER)
    assert c.h.get(f"{API}/search", params={"q": TERMINO}, headers=aliado).status_code == 403


def test_el_super_admin_tampoco_ve_otra_organizacion(db, c):
    from app.common.rate_limit import reset_all
    from app.db.models.enums import RoleCode
    from tests.work_orders_util import usuario

    reset_all()  # dos organizaciones ya gastaron los inicios de sesión de la prueba
    _, sa = usuario(db, c.h, c.org, RoleCode.SUPER_ADMIN)
    r = _buscar(c, sa)
    assert "ajen" not in str(r).lower()
    assert _ids(r, "ticket") == sorted([c.t_a, c.t_b])
