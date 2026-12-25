"""30-P1/P2: eventos de seguridad en tabla propia, con filtros, equipo relacionado y plazo de guardado."""

import json
from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.core.config import settings
from app.core.time_utils import utcnow
from app.db.models.audit_log import AuditLog
from app.db.models.client import Client
from app.db.models.client_site import ClientSite
from app.db.models.collection_snapshot import CollectionSnapshot
from app.db.models.device import Device
from app.db.models.enums import TicketPriority
from app.db.models.integration import Integration
from app.db.models.organization import Organization
from app.db.models.security_event import SecurityEvent
from app.db.models.support_ticket import SupportTicket
from app.modules.collection.services.collection_service import CollectionService
from app.modules.integrations.services.connectors import severidad_wazuh

API = "/api/v1/security-events/"


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


def _consola(db, org_id, tipo="wazuh", cliente=None):
    if cliente is None:
        cliente = Client(organization_id=org_id, company_name=f"Eventos {uuid4().hex[:8]}")
        db.add(cliente)
        db.flush()
    consola = Integration(organization_id=org_id, client_id=cliente.id, connector_type=tipo, name=f"Consola {tipo}",
                          base_url="https://consola.example.test")
    db.add(consola)
    db.commit()
    return cliente, consola


def _evento(severidad="high", ip=None, cuando=None, **extra):
    return {"@timestamp": (cuando or utcnow()).isoformat(), "event": {"category": "authentication", "severity": severidad},
            "source": {"ip": ip}, "rule": {"description": "Regla de prueba"}, "extra": extra}


def _recoger(db, consola, *eventos, equipos=(), **mas):
    CollectionService(db).register_collection_result(consola, {
        "devices": list(equipos), "snapshot": {"normalized_payload": {"events": list(eventos)}}, **mas})
    return list(db.scalars(select(SecurityEvent).where(SecurityEvent.integration_id == consola.id).order_by(SecurityEvent.id)))


def test_recoger_guarda_los_eventos_y_se_filtran(db, http_client, admin_token, seed_data):
    cliente, consola = _consola(db, seed_data["org"].id)
    res = http_client.post(f"/api/v1/integrations/{consola.id}/collect", headers=_auth(admin_token))
    assert res.status_code == 200, res.text

    def pedir(**filtros):
        r = http_client.get(API, headers=_auth(admin_token), params={"client_id": cliente.id, **filtros})
        assert r.status_code == 200, r.text
        return r.json()

    todo = pedir()
    assert todo["total"] == 3
    assert all(e["is_simulated"] for e in todo["items"])
    assert {e["client_name"] for e in todo["items"]} == {cliente.company_name}
    critico = pedir(severity="critical")
    assert critico["total"] == 1
    assert (critico["items"][0]["rule_id"], critico["items"][0]["extra"]["rule_level"]) == ("554", 14)
    # Una fuerza bruta de nivel 10 es alta, no crítica.
    assert [e["rule_id"] for e in pedir(severity="high")["items"]] == ["5712"]
    assert pedir(category="malware")["total"] == 1
    assert pedir(source_tool="Wazuh")["total"] == 3
    assert pedir(source_tool="pfsense")["total"] == 0
    assert pedir(integration_id=consola.id, days=1)["total"] == 3
    primera, segunda = pedir(limit=2), pedir(limit=2, offset=2)
    assert (primera["total"], len(primera["items"]), len(segunda["items"])) == (3, 2, 1)
    assert not {e["id"] for e in primera["items"]} & {e["id"] for e in segunda["items"]}


@pytest.mark.parametrize("filtro", [{"severity": "urgente"}, {"limit": 101}, {"days": 0}, {"offset": -1}])
def test_un_filtro_no_valido_se_rechaza(http_client, admin_token, filtro):
    assert http_client.get(API, headers=_auth(admin_token), params=filtro).status_code == 422


def test_otra_organizacion_no_se_ve_ni_filtrando_por_su_cliente(db, http_client, admin_token):
    otra = Organization(name="Otra eventos", slug=f"otra-{uuid4().hex[:8]}")
    db.add(otra)
    db.flush()
    cliente, consola = _consola(db, otra.id)
    assert len(_recoger(db, consola, _evento())) == 1
    for filtro in ({"client_id": cliente.id}, {"integration_id": consola.id}):
        assert http_client.get(API, headers=_auth(admin_token), params=filtro).json() == {"items": [], "total": 0}


def test_el_colaborador_solo_ve_los_clientes_con_trabajo_asignado(db, http_client, seed_data):
    org, colaborador = seed_data["org"].id, seed_data["collab"]
    cliente, consola = _consola(db, org)
    _recoger(db, consola, _evento())
    login = http_client.post("/api/v1/auth/login", json={"email": colaborador.email, "password": "testpassword123"})

    def total():
        res = http_client.get(API, headers=_auth(login.json()["access_token"]), params={"client_id": cliente.id})
        assert res.status_code == 200, res.text
        return res.json()["total"]

    assert total() == 0
    db.add(SupportTicket(organization_id=org, client_id=cliente.id, assigned_to=colaborador.id, title="Revisar",
                         priority=TicketPriority.MEDIUM))
    db.commit()
    assert total() == 1


def test_sin_sesion_no_hay_eventos(http_client):
    assert http_client.get(API).status_code == 401


def test_el_evento_se_relaciona_con_el_equipo_del_mismo_cliente(db, seed_data):
    org = seed_data["org"].id
    cliente, consola = _consola(db, org)
    ajeno, _ = _consola(db, org)
    sede, sede_ajena = (ClientSite(client_id=c.id, name="Sede") for c in (cliente, ajeno))
    db.add_all([sede, sede_ajena])
    db.flush()
    servidor = Device(organization_id=org, site_id=sede.id, hostname="SRV-01", ip_address="10.0.20.5")
    db.add_all([
        servidor,
        Device(organization_id=org, site_id=sede_ajena.id, hostname="ajeno", ip_address="10.0.20.5"),
        Device(organization_id=org, site_id=sede.id, hostname="a", ip_address="192.168.1.10"),
        Device(organization_id=org, site_id=sede.id, hostname="b", ip_address="192.168.1.10"),
    ])
    db.commit()
    por_ip, por_agente, repetida, externa = _recoger(
        db, consola, _evento(ip="10.0.20.5"), _evento(ip="203.0.113.9", agent="srv-01"),
        _evento(ip="192.168.1.10"), _evento(ip="203.0.113.9"))
    assert (por_ip.device_id, por_agente.device_id) == (servidor.id, servidor.id)
    assert (repetida.device_id, externa.device_id) == (None, None)


def test_varios_equipos_en_una_muestra_no_repiten_eventos(db, seed_data):
    _, consola = _consola(db, seed_data["org"].id)
    eventos = _recoger(db, consola, _evento(), equipos=[{"hostname": "uno"}, {"hostname": "dos"}])
    assert len(eventos) == 1
    assert db.scalar(select(func.count(CollectionSnapshot.id)).where(CollectionSnapshot.integration_id == consola.id)) == 2


def test_un_evento_raro_no_rompe_la_recogida(db, seed_data):
    _, consola = _consola(db, seed_data["org"].id)
    raro, con_zona = _recoger(
        db, consola, {"@timestamp": "ayer", "event": "x", "source": {"ip": "no-es-ip"}, "rule": None}, "texto",
        {**_evento("APOCALIPSIS"), "@timestamp": "2026-12-24T10:00:00-05:00", "rule": {"description": "x" * 900}})
    assert (raro.severity, raro.category, raro.source_ip, raro.rule_name) == ("medium", "other", None, "Sin descripción")
    assert (con_zona.severity, len(con_zona.rule_name), con_zona.occurred_at.hour) == ("medium", 255, 15)


def test_solo_es_real_si_el_conector_lo_dice(db, seed_data):
    _, consola = _consola(db, seed_data["org"].id)
    callado, real = _recoger(db, consola, _evento())[0], _recoger(db, consola, _evento(), simulated=False)[-1]
    assert (callado.is_simulated, real.is_simulated) == (True, False)


def test_lo_vencido_se_borra_con_registro_y_la_muestra_se_queda(db, seed_data, monkeypatch):
    org = Organization(name="Plazo", slug=f"plazo-{uuid4().hex[:8]}")
    db.add(org)
    db.flush()
    _, consola = _consola(db, org.id)
    monkeypatch.setattr(settings, "security_event_retention_days", 0)
    viejo = utcnow() - timedelta(days=40)
    assert len(_recoger(db, consola, _evento(cuando=viejo))) == 1
    monkeypatch.setattr(settings, "security_event_retention_days", 30)
    quedan = _recoger(db, consola, _evento())
    assert len(quedan) == 1 and quedan[0].occurred_at > viejo
    assert db.scalar(select(func.count(CollectionSnapshot.id)).where(CollectionSnapshot.integration_id == consola.id)) == 2
    log = db.scalar(select(AuditLog).where(AuditLog.organization_id == org.id, AuditLog.action == "security_event.purged"))
    assert json.loads(log.metadata_json) == {"count": 1, "retention_days": 30}


@pytest.mark.parametrize(("nivel", "severidad"), [
    (0, "info"), (3, "info"), (4, "low"), (6, "low"), (7, "medium"), (9, "medium"),
    (10, "high"), (13, "high"), (14, "critical"), (16, "critical"),
])
def test_los_niveles_de_wazuh_siguen_su_guia_oficial(nivel, severidad):
    assert severidad_wazuh(nivel) == severidad


def test_el_resumen_cuenta_por_dia_de_lima_y_ordena_las_reglas(db, http_client, admin_token, seed_data, monkeypatch):
    # 03:30 UTC del 24 todavía es 23 en Lima.
    monkeypatch.setattr("app.modules.collection.services.security_event_queries.utcnow", lambda: datetime(2026, 12, 24, 3, 30))
    monkeypatch.setattr(settings, "security_event_retention_days", 0)
    cliente, consola = _consola(db, seed_data["org"].id)
    rara = {**_evento("low", cuando=datetime(2026, 12, 21, 5, 0)), "rule": {"description": "Rara"}}
    _recoger(db, consola, rara,
             _evento(cuando=datetime(2026, 12, 24, 3, 0)), _evento(cuando=datetime(2026, 12, 23, 5, 0)),
             _evento(cuando=datetime(2026, 12, 23, 4, 59)), _evento(cuando=datetime(2026, 12, 21, 4, 59)))

    def resumen(**mas):
        res = http_client.get(f"{API}summary", headers=_auth(admin_token), params={"client_id": cliente.id, **mas})
        assert res.status_code == 200, res.text
        return res.json()

    tres = resumen(days=3)
    assert tres["by_day"] == [{"date": "2026-12-21", "count": 1}, {"date": "2026-12-22", "count": 1},
                              {"date": "2026-12-23", "count": 2}]
    assert (tres["total"], tres["simulated"]) == (4, 4)
    lista = http_client.get(API, headers=_auth(admin_token), params={"client_id": cliente.id, "days": 3}).json()
    assert lista["total"] == 4
    assert [(r["rule_name"], r["count"]) for r in tres["top_rules"]] == [("Regla de prueba", 3), ("Rara", 1)]
    assert (len(resumen()["by_day"]), resumen()["total"]) == (30, 5)
    assert resumen(severity="low")["total"] == 1


def test_el_resumen_no_cuenta_lo_de_otra_organizacion_ni_lo_no_asignado(db, http_client, admin_token, seed_data):
    otra = Organization(name="Otra resumen", slug=f"otra-{uuid4().hex[:8]}")
    db.add(otra)
    db.flush()
    ajeno, consola_ajena = _consola(db, otra.id)
    _recoger(db, consola_ajena, _evento())
    propio, consola = _consola(db, seed_data["org"].id)
    _recoger(db, consola, _evento())
    login = http_client.post("/api/v1/auth/login", json={"email": seed_data["collab"].email, "password": "testpassword123"})
    for token, cliente in ((admin_token, ajeno), (login.json()["access_token"], propio)):
        res = http_client.get(f"{API}summary", headers=_auth(token), params={"client_id": cliente.id}).json()
        assert (res["total"], res["simulated"], res["top_rules"]) == (0, 0, [])
