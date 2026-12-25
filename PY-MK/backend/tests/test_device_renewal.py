"""29-P3 · Renovación por cliente sin llamadas a equipos o fabricantes."""
from datetime import date, datetime
from importlib import import_module
from uuid import uuid4

import pytest

from app.db.models.catalog_device import CatalogDevice
from app.db.models.catalog_device_link import CatalogDeviceLink
from app.db.models.client import Client
from app.db.models.client_site import ClientSite
from app.db.models.device import Device
from app.db.models.organization import Organization
from tests.test_critical_device_alerts import API, _auth, _integration
from tests.test_modulos_por_persona import AD, _apagar, _escenario

alerts = import_module("app.modules.alerts.services.active_alerts_service")
catalog = import_module("app.modules.device_catalog.services.device_catalog_service")
report_url = f"{API}/catalog/devices/renewal"


@pytest.fixture
def inventory(db, seed_data, monkeypatch):
    # 31 de agosto en Lima. Seis meses después, febrero bisiesto.
    for module in (alerts, catalog):
        monkeypatch.setattr(module, "utcnow", lambda: datetime(2027, 9, 1, 4, 59, 59))
    marker = uuid4().hex[:8]
    org_id = seed_data["org"].id
    brand = f"Prueba-{marker}"
    company = Client(organization_id=org_id, company_name=f"Empresa de prueba {marker}")
    other = Client(organization_id=org_id, company_name=f"Otro cliente {marker}")
    foreign = Organization(slug=f"otra-renovacion-{marker}", name=f"Empresa ajena {marker}")
    db.add_all([company, other, foreign])
    db.flush()
    outside = Client(organization_id=foreign.id, company_name=f"Cliente ajeno {marker}")
    site = ClientSite(client_id=company.id, name="Oficina")
    integration = _integration(db, org_id)
    integration.client_id = other.id
    db.add_all([outside, site])
    db.flush()
    for i, (name, end) in enumerate([
        ("hoy", date(2027, 8, 31)), ("límite", date(2028, 2, 29)), ("futuro", date(2028, 3, 1)),
        ("sin fecha", None), ("sin fuente", date(2025, 1, 1)), ("ambiguo", date(2024, 1, 1)),
        ("ambiguo", None), ("mal enlace", date(2025, 1, 1)),
    ]):
        row = CatalogDevice(slug=f"qa-modelo-{marker}-{i}", brand=brand, model=name, category="router", eol_date=end)
        db.add(row)
        db.flush()
        if name != "sin fuente":
            source = "https://docs.example.invalid/aviso"
            if name == "mal enlace":
                source = "file:///aviso"
            db.add(CatalogDeviceLink(catalog_device_id=row.id, link_type="eol_notice", url=source))
        if name == "hoy":
            db.add(CatalogDeviceLink(catalog_device_id=row.id, link_type="eol_notice", url="https://example.invalid/v2"))
        if i != 6:
            db.add(Device(site_id=site.id, vendor=f" {brand.upper()} ", model=f" {name} ", hostname=name))
    db.add_all([
        Device(site_id=site.id, hostname="desconocido"),
        Device(site_id=site.id, hostname="retirado", vendor=brand, model="hoy", status="retired"),
        Device(site_id=site.id, hostname="inactivo", vendor=brand, model="hoy", status="inactive"),
        Device(integration_id=integration.id, hostname="otra sede", vendor=brand, model="HOY"),
        Device(organization_id=foreign.id, hostname="ajeno", vendor=brand, model="hoy"),
        Device(site_id=site.id, integration_id=integration.id, hostname="contradictorio", vendor=brand, model="hoy"),
    ])
    db.commit()
    return company.id, other.id, outside.id


def test_renewal_scope_evidence_and_boundaries(http_client, admin_token, collaborator_token, inventory):
    client, other, foreign = inventory
    headers = _auth(admin_token)
    assert http_client.get(report_url, headers=headers).status_code == 422
    assert http_client.get(report_url, headers=headers, params={"client_id": foreign}).status_code == 404
    params = {"client_id": client}
    assert http_client.get(report_url, headers=_auth(collaborator_token), params=params).status_code == 404
    result = http_client.get(report_url, headers=headers, params=params)
    assert result.status_code == 200, result.text
    data = result.json()
    assert data["client_id"] == client
    assert (data["as_of"], data["horizon"]) == ("2027-08-31", "2028-02-29")
    by_host = {d["hostname"]: d for d in data["items"]}
    assert len(data["items"]) == 8
    assert {k: v["status"] for k, v in by_host.items()} == {
        "hoy": "expired", "límite": "upcoming", "futuro": "current", "sin fecha": "unverified",
        "sin fuente": "unverified", "ambiguo": "ambiguous", "mal enlace": "unverified", "desconocido": "unmatched",
    }
    assert by_host["ambiguo"]["eol_date"] is None and by_host["ambiguo"]["catalog_id"] is None
    assert by_host["mal enlace"]["notice_url"] is None
    assert by_host["hoy"]["notice_url"] == "https://example.invalid/v2"
    result = http_client.get(report_url, headers=headers, params={"client_id": other})
    assert [r["hostname"] for r in result.json()["items"]] == ["otra sede"]


def test_eol_alerts_follow_inventory_scope(http_client, admin_token, collaborator_token, inventory):
    def active(profile, client_id=None):
        params = {} if client_id is None else {"client_id": client_id}
        result = http_client.get(f"{API}/alerts/active", headers=_auth(profile), params=params)
        assert result.status_code == 200
        return sorted(a["type"] for a in result.json() if a["type"].startswith("device_eol_"))

    assert active(admin_token, inventory[0]) == ["device_eol_expired", "device_eol_upcoming"]
    assert active(admin_token, inventory[1]) == ["device_eol_expired"]
    assert active(admin_token, inventory[2]) == []
    assert not active(collaborator_token)


@pytest.mark.parametrize("module", ["devices", "catalog-devices"])
def test_renewal_respects_disabled_module(http_client, db, seed_data, module):
    case = _escenario(db)
    brand = f"Marca-{uuid4().hex[:8]}"
    device = CatalogDevice(slug=brand.lower(), brand=brand, model="Uno", category="switch", eol_date=date(2020, 1, 1))
    site = ClientSite(client_id=case.c, name="Oficina")
    db.add_all([site, device])
    db.flush()
    db.add_all([
        CatalogDeviceLink(catalog_device_id=device.id, link_type="eol_notice", url="https://docs.example.invalid/a"),
        Device(site_id=site.id, hostname="Modelo 1", vendor=brand, model="uno"),
    ])
    db.commit()

    def check_access(code, expected):
        response = http_client.get(report_url, headers=case.h[AD], params={"client_id": case.c})
        assert response.status_code == code
        response = http_client.get(f"{API}/alerts/active", headers=case.h[AD])
        assert response.status_code == 200
        assert [a["type"] for a in response.json() if a["type"].startswith("device_eol_")] == expected

    check_access(200, ["device_eol_expired"])
    assert _apagar(http_client, case, AD, module).status_code == 200
    check_access(403, [])


@pytest.mark.parametrize("address", [
    "http://192.0.2.1", "https://[::1]", "https://localhost/a", "http://x.localhost/a",
    "https://127.1", "http://ejemplo.test:0", "https://ejemplo.test:65536/",
    "https://x@ejemplo.test", "https://demo.test/ a", "file:///ejemplo.test", "https://intranet",
])
def test_ignore_invalid_notice(address):
    from app.modules.device_catalog.renewal import _valid_notice
    assert not _valid_notice(address)
