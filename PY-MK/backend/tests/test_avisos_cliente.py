"""D-45: avisos del cliente en el portal.

El cliente ve lo que cambió en sus cosas: cotizaciones por responder, avances de sus
órdenes, respuestas del equipo en sus tickets, documentos visibles y avances de sus
proyectos. Lo que hace él mismo, lo interno y lo de otro cliente u organización no
sale. Marcar como leído solo guarda claves de avisos que la persona tiene.
"""

from __future__ import annotations

from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.common.rate_limit import reset_all
from app.core.time_utils import utcnow
from app.db.models.client import Client
from app.db.models.client_notice_read import ClientNoticeRead
from app.db.models.doc_type import DocType
from app.db.models.enums import ClientStatus, DocStatus, DocVisibility
from app.db.models.project import Project
from app.db.models.project_doc import ProjectDoc
from app.db.models.project_tracking import ProjectUpdate
from app.db.models.work_order import WorkEvent
from tests.work_orders_util import Caso

pytestmark = pytest.mark.usefixtures("seed_data")

URL = "/client-notices"


@pytest.fixture
def c(db, http_client):
    caso = Caso(db, http_client)
    for cid in (caso.cliente.id, caso.otro.id):
        db.get(Client, cid).commercial_status = ClientStatus.ACTIVE
    db.commit()
    return caso


def _avisos(c, quien=None):
    r = c.get(URL, quien or c.cli)
    assert r.status_code == 200, r.text
    return r.json()


def _claves(c, quien=None, tipo=None):
    return [n["key"] for n in _avisos(c, quien)["items"] if tipo is None or n["kind"] == tipo]


def _proyecto(c, cliente_id=None):
    p = Project(organization_id=c.org, client_id=cliente_id or c.cliente.id, name=f"Proyecto {uuid4().hex[:6]}")
    c.db.add(p)
    c.db.commit()
    return p


def _ticket(c, quien, titulo="La impresora no imprime"):
    r = c.post("/support-tickets/", quien, {"client_id": 0, "title": titulo, "priority": "medium"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_una_cotizacion_enviada_es_un_aviso_solo_para_su_cliente(c):
    _, qid = c.enviada()
    avisos = _avisos(c)
    aviso = next(n for n in avisos["items"] if n["key"] == f"cotizacion:{qid}")
    assert aviso["href"] == f"/portal/quotes/{qid}" and aviso["read"] is False
    assert avisos["unread"] >= 1
    assert f"cotizacion:{qid}" not in _claves(c, c.cli_otro)


def test_los_avances_de_la_orden_avisan_pero_no_lo_que_hace_el_cliente(c):
    oid = c.asignada()
    assert c.mover(oid, c.tec, "in_progress").status_code == 200
    assert c.mover(oid, c.tec, "completed", note="Equipo cambiado y probado").status_code == 200
    assert c.mover(oid, c.cli, "accepted").status_code == 200
    ordenes = [n for n in _avisos(c)["items"] if n["kind"] == "orden"]
    titulos = " | ".join(n["title"] for n in ordenes)
    assert "ya tiene responsable" in titulos and "Empezó" in titulos and "espera tu conformidad" in titulos
    assert all(n["href"] == f"/portal/work-orders/{oid}" for n in ordenes)
    # La conformidad la dio el propio cliente: no se le avisa de lo que hizo él.
    assert len(ordenes) == 3
    assert any(n["detail"] == "Equipo cambiado y probado" for n in ordenes)
    assert _claves(c, c.cli_otro, "orden") == []


def test_una_nota_interna_de_la_orden_no_es_un_aviso(c):
    oid = c.asignada()
    antes = set(_claves(c, tipo="orden"))
    c.db.add(WorkEvent(organization_id=c.org, work_order_id=oid, from_status="assigned", to_status="in_progress",
                       note="El cliente debe dos facturas", internal=True))
    c.db.commit()
    assert set(_claves(c, tipo="orden")) == antes
    assert all("facturas" not in (n["detail"] or "") for n in _avisos(c)["items"])


def test_la_respuesta_del_equipo_avisa_y_el_mensaje_propio_no(c):
    tid = _ticket(c, c.cli)
    r = c.post(f"/support-tickets/{tid}/events", c.admin, {"event_type": "team_reply", "notes": "Lo revisamos mañana."})
    assert r.status_code == 201, r.text
    assert c.post(f"/support-tickets/{tid}/messages", c.cli, {"text": "Gracias"}).status_code == 201
    assert c.post(f"/support-tickets/{tid}/events", c.admin, {"event_type": "manual_note", "notes": "Interno"}).status_code == 201
    tickets = [n for n in _avisos(c)["items"] if n["kind"] == "ticket"]
    assert len(tickets) == 1
    assert tickets[0]["detail"] == "Lo revisamos mañana." and "respondió" in tickets[0]["title"]
    assert tickets[0]["href"] == f"/portal/tickets?ticket={tid}"
    assert _claves(c, c.cli_otro, "ticket") == []


def test_solo_los_documentos_visibles_para_el_cliente_avisan(c):
    p = _proyecto(c)
    tipo = DocType(name=f"Informe {uuid4().hex[:8]}")
    c.db.add(tipo)
    c.db.flush()
    visible = ProjectDoc(project_id=p.id, doc_type_id=tipo.id, title="Informe de red", visibility=DocVisibility.CLIENT,
                         status=DocStatus.ACTIVE, enabled=True, version=2)
    interno = ProjectDoc(project_id=p.id, doc_type_id=tipo.id, title="Costos internos", visibility=DocVisibility.INTERNAL,
                         status=DocStatus.ACTIVE, enabled=True)
    borrador = ProjectDoc(project_id=p.id, doc_type_id=tipo.id, title="Borrador", visibility=DocVisibility.CLIENT,
                          status=DocStatus.DRAFT, enabled=True)
    c.db.add_all([visible, interno, borrador])
    c.db.commit()
    docs = [n for n in _avisos(c)["items"] if n["kind"] == "documento"]
    assert [n["key"] for n in docs] == [f"documento:{visible.id}:2"]
    assert docs[0]["title"] == "Nueva versión de Informe de red"
    assert _claves(c, c.cli_otro, "documento") == []


def test_los_avances_visibles_del_proyecto_avisan_y_los_internos_y_viejos_no(c):
    p = _proyecto(c)
    ajeno = _proyecto(c, c.otro.id)
    c.db.add_all([
        ProjectUpdate(organization_id=c.org, project_id=p.id, kind="milestone", title="Red instalada", visible_to_client=True),
        ProjectUpdate(organization_id=c.org, project_id=p.id, kind="update", title="Margen bajo", visible_to_client=False),
        ProjectUpdate(organization_id=c.org, project_id=p.id, kind="update", title="Hace mucho", visible_to_client=True,
                      created_at=utcnow() - timedelta(days=40)),
        ProjectUpdate(organization_id=c.org, project_id=ajeno.id, kind="update", title="Del otro", visible_to_client=True),
    ])
    c.db.commit()
    avances = [n for n in _avisos(c)["items"] if n["kind"] == "avance"]
    assert [n["title"] for n in avances] == [f"{p.name}: Red instalada"]
    assert avances[0]["href"] == f"/portal/projects/{p.id}"


def test_marcar_como_leido_uno_y_todos(db, c):
    _, qid = c.enviada()
    oid = c.asignada()
    clave = f"cotizacion:{qid}"
    r = c.post(f"{URL}/read", c.cli, {"keys": [clave]})
    assert r.status_code == 200, r.text
    assert next(n for n in r.json()["items"] if n["key"] == clave)["read"] is True
    despues = _avisos(c)
    assert next(n for n in despues["items"] if n["key"] == clave)["read"] is True
    assert despues["unread"] == sum(not n["read"] for n in despues["items"]) and despues["unread"] >= 1
    # Volver a marcar no duplica.
    assert c.post(f"{URL}/read", c.cli, {"keys": [clave]}).status_code == 200
    assert db.scalar(select(func.count()).select_from(ClientNoticeRead).where(ClientNoticeRead.notice_key == clave)) == 1
    todos = c.post(f"{URL}/read-all", c.cli)
    assert todos.status_code == 200 and todos.json()["unread"] == 0
    assert _avisos(c)["unread"] == 0
    assert any(n["key"].startswith("orden:") and n["href"].endswith(f"/{oid}") for n in _avisos(c)["items"])


def test_no_se_guardan_claves_ajenas_ni_inventadas(db, c):
    _, qid = c.enviada()
    r = c.post(f"{URL}/read", c.cli_otro, {"keys": [f"cotizacion:{qid}", "orden:999999", "x" * 80]})
    assert r.status_code == 200 and r.json()["items"] == []
    assert db.scalar(select(func.count()).select_from(ClientNoticeRead).where(ClientNoticeRead.notice_key.in_(
        [f"cotizacion:{qid}", "orden:999999", "x" * 80]))) == 0
    assert next(n for n in _avisos(c)["items"] if n["key"] == f"cotizacion:{qid}")["read"] is False


@pytest.mark.parametrize("cuerpo", [{"keys": []}, {"keys": ["a"] * 51}, {}])
def test_la_marca_valida_la_lista(c, cuerpo):
    assert c.post(f"{URL}/read", c.cli, cuerpo).status_code == 422


def test_el_equipo_no_tiene_avisos_del_portal(c):
    for quien in (c.admin, c.tec):
        assert c.get(URL, quien).status_code == 403
        assert c.post(f"{URL}/read-all", quien).status_code == 403


def test_un_cliente_de_otra_organizacion_no_ve_nada_de_esta(db, c):
    _, qid = c.enviada()
    oid = c.asignada()
    reset_all()  # la segunda organización también inicia sesión
    otra = Caso(db, c.h)
    claves = _claves(otra, otra.cli)
    assert f"cotizacion:{qid}" not in claves
    assert not any(k.startswith("orden:") for k in claves)
    r = otra.post(f"{URL}/read", otra.cli, {"keys": [f"cotizacion:{qid}"]})
    assert r.status_code == 200 and r.json()["unread"] == 0
    assert db.scalar(select(func.count()).select_from(ClientNoticeRead).where(
        ClientNoticeRead.notice_key == f"cotizacion:{qid}")) == 0
    assert f"/portal/work-orders/{oid}" not in str(_avisos(otra, otra.cli))
