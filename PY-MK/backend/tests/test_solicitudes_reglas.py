"""Qué se puede pedir, y qué pasa con una solicitud cerrada o ya convertida."""

import json
from uuid import uuid4

import pytest

from app.db.models.audit_log import AuditLog
from app.db.models.enums import ServiceRequestStatus
from app.db.models.organization import Organization
from app.db.models.service import Service
from app.db.models.service_request import ServiceRequest
from tests.conftest import API
from tests.test_solicitud_a_proyecto import _auth, _convertir, _escenario


@pytest.fixture
def propio(db, seed_data):
    return _escenario(db, seed_data["org"].id)


def _pedir(c, service_id, headers=None):
    return c.post(f"{API}/services/requests", headers=headers, json={
        "service_id": service_id, "requester_name": "Persona", "requester_email": "persona@example.com"})


def _estado(c, token, request_id, status):
    return c.patch(f"{API}/services/requests/{request_id}", headers=_auth(token), json={"status": status})


@pytest.mark.parametrize("campos", [{"active": False}, {"is_public": False}])
def test_solo_se_pide_lo_que_se_ofrece(http_client, db, propio, campos):
    servicio = propio["servicio"]
    for campo, valor in campos.items():
        setattr(servicio, campo, valor)
    db.commit()
    r = _pedir(http_client, servicio.id)
    assert r.status_code == 404 and "no está disponible" in r.json()["detail"]
    assert db.query(ServiceRequest).filter_by(service_id=servicio.id).count() == 1


def test_un_servicio_inexistente_o_de_otra_organizacion_no_se_pide(http_client, db, admin_token, propio):
    assert _pedir(http_client, 99999999).status_code == 404
    x = uuid4().hex[:8]
    otra = Organization(name=f"R {x}", slug=f"r-{x}")
    db.add(otra)
    db.flush()
    ajeno = Service(organization_id=otra.id, title="Ajeno", slug=f"ajeno-{x}")
    db.add(ajeno)
    db.commit()
    assert _pedir(http_client, ajeno.id, _auth(admin_token)).status_code == 404
    assert _pedir(http_client, propio["servicio"].id).status_code == 201


def test_cerrar_y_reabrir_queda_en_la_auditoria(http_client, db, admin_token, propio):
    i = propio["solicitud"].id
    assert _estado(http_client, admin_token, i, "CLOSED").json()["status"] == "CLOSED"
    assert _estado(http_client, admin_token, i, "CLOSED").status_code == 200
    r = _convertir(http_client, admin_token, i, project_type_id=propio["tipo"].id)
    assert r.status_code == 409 and "cerrada" in r.json()["detail"]
    assert _estado(http_client, admin_token, i, "REVIEW").json()["status"] == "REVIEW"
    filas = db.query(AuditLog).filter_by(action="service_request.status_changed", entity_id=str(i)).order_by(AuditLog.id)
    assert [json.loads(f.metadata_json) for f in filas] == [
        {"before": "REVIEW", "after": "CLOSED"}, {"before": "CLOSED", "after": "REVIEW"}]


def test_una_convertida_no_se_reabre(http_client, db, admin_token, propio):
    i = propio["solicitud"].id
    assert _convertir(http_client, admin_token, i, project_type_id=propio["tipo"].id).status_code == 201
    assert _estado(http_client, admin_token, i, "NEW").status_code == 409
    db.expire_all()
    assert db.get(ServiceRequest, i).status == ServiceRequestStatus.CLOSED


def test_un_tipo_desactivado_no_crea_proyecto(http_client, db, admin_token, propio):
    propio["tipo"].is_active = False
    db.commit()
    r = _convertir(http_client, admin_token, propio["solicitud"].id, project_type_id=propio["tipo"].id)
    assert r.status_code == 409 and "desactivado" in r.json()["detail"]


def test_repetir_el_nombre_de_un_servicio_se_explica(http_client, admin_token, propio):
    cuerpo = {"title": "Repetido", "slug": propio["servicio"].slug}
    r = http_client.post(f"{API}/services/", headers=_auth(admin_token), json=cuerpo)
    assert r.status_code == 409 and "Ya existe" in r.json()["detail"]
