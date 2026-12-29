"""Composición versionada, vigencia y acceso a referencias privadas."""

from app.db.models.enums import RoleCode
from app.db.models.service import Service
from tests.test_servicios_borrador_aprobacion import API, _accion, _guardar, _escenario

SA, AD, CO, CL = RoleCode.SUPER_ADMIN, RoleCode.ADMIN, RoleCode.COLLABORATOR, RoleCode.CLIENT


def _component(db, organization):
    service = Service(organization_id=organization, slug="componente-qa", title="Buzón profesional")
    db.add(service)
    db.commit()
    return service


def _package(service_id, **extra):
    return {"kind": "package", "components": [
        {"service_id": service_id, "service_title": "Nombre no fiable", "quantity": 5, "unit": "buzones", "duration_months": 12},
    ], **extra}


def test_private_refs_survive_admin_edit_but_never_leave_the_superadmin_editor(db, http_client, seed_data):
    e = _escenario(db)
    component = _component(db, e.org)
    refs = [{"label": "QA", "url": "https://github.com/example/demo-private"}]
    offer = _package(component.id, private_repositories=refs)
    r = _guardar(http_client, e, SA, offer_details=offer)
    assert r.status_code == 200, r.text
    draft = r.json()["draft"]
    assert draft["offer_details"]["components"][0]["service_title"] == "Buzón profesional"
    assert draft["offer_details"]["private_repositories"] == refs
    url = f"{API}/services/{e.s}/revisions"
    assert http_client.get(url, headers=e.h[CO]).status_code == 403
    assert http_client.get(url, headers=e.h[CL]).status_code == 403
    assert http_client.get(url, headers=e.h[RoleCode.PARTNER]).status_code == 403
    assert http_client.get(url).status_code == 401
    assert http_client.get(url, headers=e.h[AD]).json()["draft"]["offer_details"]["private_repositories"] is None
    assert _guardar(http_client, e, AD, 1, offer_details=offer).status_code == 403
    r = _guardar(http_client, e, AD, 1, offer_details=_package(component.id))
    assert r.status_code == 200, r.text
    assert _accion(http_client, e, "submit", 2).status_code == 200
    result = _accion(http_client, e, "publish", 3, SA)
    assert result.status_code == 200, result.text
    assert result.json()["live"]["offer_details"]["private_repositories"] == refs
    for headers in ({}, e.h[AD], e.h[CL], e.h[SA]):
        listing = http_client.get(f"{API}/services/", headers=headers).json()
        row = next(item for item in listing if item["id"] == e.s)
        assert row["offer_type"] == "package" and "offer_details" not in row
    assert http_client.delete(f"{API}/services/{component.id}", headers=e.h[SA]).status_code == 409


def test_components_and_validity_are_checked(db, http_client, seed_data):
    e = _escenario(db)
    component = _component(db, e.org)
    other = _escenario(db)
    assert _guardar(http_client, e, offer_details=_package(e.s)).status_code == 422
    assert _guardar(http_client, e, offer_details=_package(other.s)).status_code == 404
    duplicate = _package(component.id)
    duplicate["components"] *= 2
    assert _guardar(http_client, e, offer_details=duplicate).status_code == 422
    offer = _package(component.id, valid_from="2001-01-01", valid_until="2000-01-01")
    assert _guardar(http_client, e, offer_details=offer).status_code == 422
    offer = _package(component.id, valid_from="2000-01-01", valid_until="2001-01-01")
    assert _guardar(http_client, e, offer_details=offer).status_code == 200
    assert _accion(http_client, e, "submit", 1).status_code == 200
    assert _accion(http_client, e, "publish", 2, SA).status_code == 200
    assert all(row["id"] != e.s for row in http_client.get(f"{API}/services/").json())
    assert any(row["id"] == e.s for row in http_client.get(f"{API}/services/", headers=e.h[SA]).json())
