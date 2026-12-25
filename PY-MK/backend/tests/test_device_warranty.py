"""18-P-05. Vencimiento inclusivo en Lima y aislamiento del inventario."""

from datetime import date, datetime
from importlib import import_module

from sqlalchemy import select

from app.db.models.audit_log import AuditLog
from app.db.models.client import Client
from app.db.models.client_site import ClientSite
from app.db.models.device import Device
from app.db.models.organization import Organization
from tests.test_critical_device_alerts import API, _auth, _integration


alerts = import_module("app.modules.alerts.services.active_alerts_service")


def warranties(http_client, token, client_id=None):
    params = {} if client_id is None else {"client_id": client_id}
    result = http_client.get(f"{API}/alerts/active", headers=_auth(token), params=params)
    assert result.status_code == 200, result.text
    return [a for a in result.json() if a["type"] == "warranty_expired"]


def test_warranty_write_expiry_and_clear(db, http_client, admin_token, seed_data, monkeypatch):
    org_id = seed_data["org"].id
    integration = _integration(db, org_id)
    db.commit()
    headers = _auth(admin_token)
    payload = {"hostname": "equipo-prueba", "integration_id": integration.id,
               "warranty_expires_at": "2026-12-15"}
    result = http_client.post(f"{API}/devices/", headers=headers, json=payload)
    assert result.status_code == 201, result.text
    device_id = result.json()["id"]
    assert result.json()["warranty_expires_at"] == "2026-12-15"
    url = f"{API}/devices/{device_id}"

    monkeypatch.setattr(alerts, "utcnow", lambda: datetime(2026, 12, 16, 4, 59, 59))
    assert not warranties(http_client, admin_token)
    monkeypatch.setattr(alerts, "utcnow", lambda: datetime(2026, 12, 16, 5))
    [expired] = warranties(http_client, admin_token)
    assert (expired["entity_id"], expired["entity_type"], expired["severity"]) == (device_id, "device", "warning")
    assert "15/12/2026" in expired["message"]
    assert "equipo-prueba" in expired["message"]
    assert http_client.patch(url, headers=headers, json={"vendor": "ejemplo"}).status_code == 200
    assert http_client.get(url, headers=headers).json()["warranty_expires_at"] == "2026-12-15"
    for value in ("2026-02-30", "ayer", 0, "2026-12-15T00:00:00Z"):
        assert http_client.patch(url, headers=headers, json={"warranty_expires_at": value}).status_code == 422
    for value in ("2027-01-01", "2026-12-12", None):
        changed = http_client.patch(url, headers=headers, json={"warranty_expires_at": value})
        assert changed.status_code == 200
        assert changed.json()["warranty_expires_at"] == value
        assert bool(warranties(http_client, admin_token)) == (value == "2026-12-12")
    assert db.scalar(select(AuditLog.id).where(
        AuditLog.organization_id == org_id, AuditLog.entity_id == str(device_id), AuditLog.action == "device.updated"
    )) is not None


def test_warranty_scope_and_inactive(db, http_client, admin_token, collaborator_token, seed_data, monkeypatch):
    monkeypatch.setattr(alerts, "utcnow", lambda: datetime(2026, 12, 16, 5))
    org_id = seed_data["org"].id
    other = Organization(slug="warranty-other", name="Otra")
    client = Client(organization_id=org_id, company_name="A")
    second = Client(organization_id=org_id, company_name="B")
    db.add_all([client, second, other])
    db.flush()
    site = ClientSite(client_id=client.id, name="Lima")
    integration = _integration(db, org_id)
    integration.client_id = second.id
    db.add(site)
    db.flush()

    def add(name, **fields):
        device = Device(hostname=name, warranty_expires_at=date(2026, 12, 14), **fields)
        db.add(device)
        return device

    local = add("local", site_id=site.id)
    remote = add("integracion", integration_id=integration.id, criticality="critical", status="offline")
    add("fuera", organization_id=other.id)
    for status in ("retired", "inactive"):
        add(status, site_id=site.id, status=status)
    db.add(Device(hostname="sin-fecha", site_id=site.id))
    db.commit()

    assert {a["entity_id"] for a in warranties(http_client, admin_token)} == {local.id, remote.id}
    assert [a["entity_id"] for a in warranties(http_client, admin_token, client.id)] == [local.id]
    assert [a["entity_id"] for a in warranties(http_client, admin_token, second.id)] == [remote.id]
    assert not warranties(http_client, collaborator_token)
    result = http_client.get(f"{API}/alerts/active", headers=_auth(admin_token))
    kinds = [a["type"] for a in result.json() if a["entity_type"] == "device" and a["entity_id"] == remote.id]
    assert kinds == ["critical_device_offline", "warranty_expired"]
