"""Alta transaccional de un paquete desde la biblioteca comercial."""

from sqlalchemy import select

from app.db.models.service import Service
from tests.test_paquetes_servicios import SA, AD, CO, CL, RoleCode, _component
from tests.test_servicios_borrador_aprobacion import API, _escenario


def _payload(service_id):
    return {
        "title": "Paquete inicial", "slug": "paquete-inicial", "active": False, "is_public": False,
        "readiness": "pilot", "offer_type": "package",
        "package_parts": [
            {"service_id": service_id, "quantity": 5, "unit": "buzones"},
            {"new_service": {"title": "Dominio", "slug": "dominio", "tools": ["DNS"]},
             "quantity": 1, "unit": "dominio", "duration_months": 12},
            {"new_service": {"title": "Laboratorio", "slug": "lab", "training_goal": "Ensayar el cambio"},
             "quantity": 1, "unit": "sesión"},
        ],
    }


def test_package_uses_actual_links_and_keeps_new_items_private(db, http_client, seed_data):
    e = _escenario(db)
    existing = _component(db, e.org)
    body = _payload(existing.id)
    url = f"{API}/services/"
    result = http_client.post(url, headers=e.h[AD], json=body)
    assert result.status_code == 201, result.text
    package_id = result.json()["id"]
    details = http_client.get(f"{url}{package_id}/revisions", headers=e.h[SA]).json()["live"]["offer_details"]
    parts = details["components"]
    assert [p["service_title"] for p in parts] == ["Buzón profesional", "Dominio", "Laboratorio"]
    assert parts[0]["service_id"] == existing.id and parts[0]["quantity"] == 5
    assert parts[1]["duration_months"] == 12
    created_ids = {package_id, parts[1]["service_id"], parts[2]["service_id"]}
    internal = {r["id"]: r for r in http_client.get(url, headers=e.h[AD]).json()}
    assert all(not internal[i]["active"] and not internal[i]["is_public"] for i in created_ids)
    assert internal[parts[1]["service_id"]]["tools"] == ["DNS"]
    assert internal[parts[2]["service_id"]]["training_goal"] == "Ensayar el cambio"
    assert internal[parts[2]["service_id"]]["readiness"] == "training"
    assert internal[existing.id]["active"] is True
    for headers in ({}, e.h[CL], e.h[RoleCode.PARTNER]):
        assert created_ids.isdisjoint(r["id"] for r in http_client.get(url, headers=headers).json())
    assert http_client.post(url, headers=e.h[AD], json=body).status_code == 409
    assert http_client.delete(f"{url}{existing.id}", headers=e.h[SA]).status_code == 409


def test_package_rejects_invalid_selections_and_rolls_back_all_rows(db, http_client, seed_data):
    e = _escenario(db)
    other = _escenario(db)
    existing = _component(db, e.org)
    before = set(db.scalars(select(Service.id)))

    def create(body, role=SA):
        return http_client.post(f"{API}/services/", headers=e.h[role], json=body).status_code

    body = _payload(existing.id)
    for role in (CO, CL, RoleCode.PARTNER):
        assert create(body, role) == 403
    assert create(_payload(other.s)) == 404
    for change in ({"offer_type": "service"}, {"active": True}, {"is_public": True}, {"readiness": "available"}):
        assert create({**body, **change}) == 422
    items = body["package_parts"]
    assert create({**body, "package_parts": items + [items[0]]}) == 422
    assert create({**body, "package_parts": [{**items[0], "quantity": 0}]}) == 422
    assert create({**body, "package_parts": [{**items[1], "service_id": existing.id}]}) == 422
    items[2]["new_service"]["slug"] = existing.slug
    assert create(body) == 409
    assert set(db.scalars(select(Service.id))) == before
