"""D-29: la conversación de un ticket en el portal.

Primero, lo que importa: una nota interna del equipo nunca llega al cliente.
"""

from __future__ import annotations

import pytest
from sqlalchemy import func, select

from app.db.models.audit_log import AuditLog
from app.db.models.support_ticket import SupportTicket, SupportTicketEvent
from tests.conftest import API
from tests.work_orders_util import Caso

pytestmark = pytest.mark.usefixtures("seed_data")
URL = f"{API}/support-tickets"


@pytest.fixture
def c(db, http_client):
    caso = Caso(db, http_client)
    r = http_client.post(f"{URL}/", json={"client_id": 0, "title": "No hay internet", "priority": "medium"}, headers=caso.cli)
    assert r.status_code == 201, r.text
    caso.ticket = r.json()["id"]
    return caso


def _ver(c, quien):
    r = c.h.get(f"{URL}/{c.ticket}", headers=quien)
    assert r.status_code == 200, r.text
    return r.json()


def _evento(c, tipo, notas, quien=None):
    return c.h.post(f"{URL}/{c.ticket}/events", json={"event_type": tipo, "notes": notas}, headers=quien or c.admin)


def _mensaje(c, texto, quien=None):
    return c.h.post(f"{URL}/{c.ticket}/messages", json={"text": texto}, headers=quien or c.cli)


def test_una_nota_interna_nunca_llega_al_cliente(c):
    for tipo in ("manual_note", "note", "comment", "internal", "cualquier_otro"):
        assert _evento(c, tipo, f"Nota interna {tipo}: el cliente debe 3 facturas").status_code == 201
    assert _evento(c, "team_reply", "Ya revisamos el router, lo cambiamos mañana.").status_code == 201
    visto = _ver(c, c.cli)
    assert [e["notes"] for e in visto["events"]] == ["Ya revisamos el router, lo cambiamos mañana."]
    assert "Nota interna" not in str(visto)
    # El equipo sí lo ve todo.
    assert len(_ver(c, c.admin)["events"]) == 6


def test_el_cliente_responde_y_la_conversacion_sale_en_orden(db, c):
    _evento(c, "team_reply", "¿Desde cuándo pasa?")
    assert c.h.patch(f"{URL}/{c.ticket}", json={"status": "pending"}, headers=c.admin).status_code == 200
    r = _mensaje(c, "  Desde ayer en la tarde.  ")
    assert r.status_code == 201, r.text
    assert r.json()["event_type"] == "client_message" and r.json()["notes"] == "Desde ayer en la tarde."
    visto = _ver(c, c.cli)
    assert [(e["event_type"], e["notes"]) for e in visto["events"] if e["event_type"] != "status_change"] == [
        ("team_reply", "¿Desde cuándo pasa?"), ("client_message", "Desde ayer en la tarde.")]
    # Esperaba su respuesta: al responder, vuelve a atención y queda en el historial.
    assert visto["status"] == "open"
    cambios = [(e["from_status"], e["to_status"]) for e in visto["events"] if e["event_type"] == "status_change"]
    assert cambios[-1] == ("pending", "open")
    assert db.scalar(select(func.count()).select_from(AuditLog).where(
        AuditLog.organization_id == c.org, AuditLog.action == "support_ticket.client_message")) == 1


def test_solo_el_cliente_del_ticket_escribe_mensajes_de_cliente(db, c):
    for quien in (c.cli_otro, c.admin, c.tec):
        assert _mensaje(c, "No debería entrar", quien).status_code in (403, 404)
    assert _evento(c, "client_message", "Hacerse pasar por el cliente").status_code == 422
    otra = Caso(db, c.h)
    assert _mensaje(c, "Ajeno", otra.cli).status_code == 404
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(SupportTicketEvent)
                     .where(SupportTicketEvent.ticket_id == c.ticket)) == 0


@pytest.mark.parametrize("texto", ["", "   ", "x" * 2001])
def test_un_mensaje_vacio_o_demasiado_largo_se_rechaza(db, c, texto):
    assert _mensaje(c, texto).status_code == 422
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(SupportTicketEvent)
                     .where(SupportTicketEvent.ticket_id == c.ticket)) == 0


def test_un_ticket_cerrado_no_admite_mensajes(db, c):
    assert c.h.patch(f"{URL}/{c.ticket}", json={"status": "closed", "resolution": "Se cambió el router."}, headers=c.admin).status_code == 200
    r = _mensaje(c, "Sigue fallando")
    assert r.status_code == 409 and "nuevo" in r.json()["detail"]
    db.expire_all()
    assert db.get(SupportTicket, c.ticket).status == "closed"
