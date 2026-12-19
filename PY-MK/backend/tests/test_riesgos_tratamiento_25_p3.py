"""25-P3: tratamiento, vínculo con controles del SGSI y aceptación formal."""

import json
from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.core.time_utils import utcnow
from app.db.models.audit_log import AuditLog
from app.db.models.compliance import ComplianceControl, ComplianceFramework
from app.db.models.enums import RoleCode
from app.db.models.project_member import ProjectMember
from app.db.models.risk import Risk
from tests.conftest import API
from tests.test_modulos_por_persona import _escenario
from tests.test_risks import _asset_payload, _risk_payload

pytestmark = pytest.mark.usefixtures("seed_data")

ADMIN, COLAB = RoleCode.ADMIN, RoleCode.COLLABORATOR


@pytest.fixture
def e(db):
    return _escenario(db)


@pytest.fixture
def controles(db):
    s = uuid4().hex[:6]
    marco = ComplianceFramework(name=f"ISO prueba {s}", version="2022", slug=f"iso-{s}")
    db.add(marco)
    db.flush()
    filas = [ComplianceControl(framework_id=marco.id, code=f"A.5.{i}", parent_code="A.5", category="org", title=f"Control {i}")
             for i in (1, 2)]
    db.add_all(filas)
    db.commit()
    return [c.id for c in filas]


def _riesgo(http, h, client_id, **extra):
    asset = http.post(f"{API}/risks/assets", headers=h, json=_asset_payload(client_id)).json()
    r = http.post(f"{API}/risks/", headers=h, json=_risk_payload(client_id, asset["id"], **extra))
    assert r.status_code == 201, r.text
    return r.json()


def _acciones(db, risk_id):
    return [a for a, in db.execute(select(AuditLog.action).where(AuditLog.entity_type == "risks", AuditLog.entity_id == str(risk_id)))]


# --- Aceptación (requisito 22, regla 1) ---------------------------------------


def test_aceptar_exige_admin_justificacion_y_queda_en_auditoria(db, http_client, e):
    r = _riesgo(http_client, e.h[ADMIN], e.c)
    url = f"{API}/risks/{r['id']}/accept"
    assert http_client.post(url, headers=e.h[ADMIN], json={"justification": "corta"}).status_code == 422
    assert http_client.post(url, headers=e.h[COLAB], json={"justification": "x" * 40}).status_code == 403

    ok = http_client.post(url, headers=e.h[ADMIN], json={"justification": "El costo del control supera el impacto esperado."})
    assert ok.status_code == 200, ok.text
    cuerpo = ok.json()
    assert cuerpo["status"] == "accepted" and cuerpo["treatment"] == "accept"
    assert cuerpo["accepted_by_user_id"] == e.u[ADMIN] and cuerpo["accepted_at"]
    log = db.scalar(select(AuditLog).where(AuditLog.action == "risk.accepted", AuditLog.entity_id == str(r["id"])))
    assert log is not None and "supera el impacto" in json.loads(log.metadata_json)["justification"]


@pytest.mark.parametrize("campos", [{"status": "accepted"}, {"treatment": "accept"}])
def test_no_se_acepta_por_la_puerta_de_atras(http_client, e, campos):
    r = _riesgo(http_client, e.h[ADMIN], e.c)
    assert http_client.put(f"{API}/risks/{r['id']}", headers=e.h[ADMIN], json=campos).status_code == 422
    asset = http_client.post(f"{API}/risks/assets", headers=e.h[ADMIN], json=_asset_payload(e.c)).json()
    alta = http_client.post(f"{API}/risks/", headers=e.h[ADMIN], json=_risk_payload(e.c, asset["id"], **campos))
    assert alta.status_code == 422


def test_deshacer_la_aceptacion_es_de_admin_y_limpia_el_riesgo(db, http_client, e):
    db.add(ProjectMember(project_id=e.p, user_id=e.u[COLAB]))
    db.commit()
    r = _riesgo(http_client, e.h[ADMIN], e.c)
    http_client.post(f"{API}/risks/{r['id']}/accept", headers=e.h[ADMIN], json={"justification": "Riesgo residual dentro del apetito definido."})

    assert http_client.put(f"{API}/risks/{r['id']}", headers=e.h[COLAB], json={"status": "assessed"}).status_code == 403
    # Mover factores sin tocar la decisión sigue permitido.
    assert http_client.put(f"{API}/risks/{r['id']}", headers=e.h[COLAB], json={"likelihood": 3}).status_code == 200

    rev = http_client.put(f"{API}/risks/{r['id']}", headers=e.h[ADMIN], json={"treatment": "mitigate"})
    assert rev.status_code == 200, rev.text
    cuerpo = rev.json()
    assert cuerpo["status"] == "assessed" and cuerpo["accepted_at"] is None and cuerpo["acceptance_justification"] is None
    assert {"risk.accepted", "risk.acceptance_revoked"} <= set(_acciones(db, r["id"]))


# --- Tratamiento y responsable: solo administración ---------------------------


def test_colaborador_no_asigna_tratamiento_ni_responsable(db, http_client, e):
    db.add(ProjectMember(project_id=e.p, user_id=e.u[COLAB]))
    db.commit()
    r = _riesgo(http_client, e.h[ADMIN], e.c)
    url = f"{API}/risks/{r['id']}"
    assert http_client.put(url, headers=e.h[COLAB], json={"treatment": "mitigate"}).status_code == 403
    assert http_client.put(url, headers=e.h[COLAB], json={"owner_user_id": e.u[COLAB]}).status_code == 403
    assert http_client.put(url, headers=e.h[ADMIN], json={"treatment": "mitigate", "owner_user_id": e.u[COLAB]}).status_code == 200


def test_responsable_de_otra_organizacion_da_404(db, http_client, e):
    otra = _escenario(db)
    r = _riesgo(http_client, e.h[ADMIN], e.c)
    assert http_client.put(f"{API}/risks/{r['id']}", headers=e.h[ADMIN], json={"owner_user_id": otra.u[ADMIN]}).status_code == 404


# --- Controles y plan de tratamiento (requisitos 19, 21 y 23) -----------------


def test_plan_de_controles_con_responsable_fecha_y_estado(db, http_client, e, controles):
    r = _riesgo(http_client, e.h[ADMIN], e.c)
    base = f"{API}/risks/{r['id']}/controls"
    alta = http_client.post(base, headers=e.h[ADMIN], json={"control_id": controles[0], "owner_user_id": e.u[ADMIN], "due_date": "2027-03-31"})
    assert alta.status_code == 201, alta.text
    plan = alta.json()["controls"]
    assert plan[0]["control_code"] == "A.5.1" and plan[0]["status"] == "planned" and plan[0]["due_date"] == "2027-03-31"

    assert http_client.post(base, headers=e.h[ADMIN], json={"control_id": controles[0]}).status_code == 409
    assert http_client.post(base, headers=e.h[ADMIN], json={"control_id": 99999999}).status_code == 404
    assert http_client.post(base, headers=e.h[COLAB], json={"control_id": controles[1]}).status_code == 403

    rc = plan[0]["id"]
    upd = http_client.patch(f"{base}/{rc}", headers=e.h[ADMIN], json={"status": "implemented"})
    assert upd.status_code == 200 and upd.json()["controls"][0]["status"] == "implemented"
    assert http_client.patch(f"{base}/{rc}", headers=e.h[ADMIN], json={"status": None}).status_code == 422

    quitar = http_client.delete(f"{base}/{rc}", headers=e.h[ADMIN])
    assert quitar.status_code == 200 and quitar.json()["controls"] == []
    assert {"risk.control_added", "risk.control_updated", "risk.control_removed"} <= set(_acciones(db, r["id"]))


def test_controles_de_un_riesgo_ajeno_dan_404(db, http_client, e, controles):
    otra = _escenario(db)
    r = _riesgo(http_client, otra.h[ADMIN], otra.c)
    assert http_client.post(f"{API}/risks/{r['id']}/controls", headers=e.h[ADMIN], json={"control_id": controles[0]}).status_code == 404


def test_tratado_sin_controles_se_marca_como_inconsistente(http_client, e, controles):
    r = _riesgo(http_client, e.h[ADMIN], e.c)
    marcado = http_client.put(f"{API}/risks/{r['id']}", headers=e.h[ADMIN], json={"status": "treated"}).json()
    assert any("sin controles" in p for p in marcado["inconsistencies"])
    con = http_client.post(f"{API}/risks/{r['id']}/controls", headers=e.h[ADMIN], json={"control_id": controles[0]}).json()
    assert con["inconsistencies"] == []


def test_cerrar_exige_un_control_implementado(http_client, e, controles):
    r = _riesgo(http_client, e.h[ADMIN], e.c)
    url = f"{API}/risks/{r['id']}"
    assert http_client.put(url, headers=e.h[ADMIN], json={"status": "closed"}).status_code == 422
    plan = http_client.post(f"{url}/controls", headers=e.h[ADMIN], json={"control_id": controles[0], "status": "implemented"}).json()
    assert http_client.put(url, headers=e.h[ADMIN], json={"status": "closed"}).status_code == 200
    rc = plan["controls"][0]["id"]
    assert http_client.delete(f"{url}/controls/{rc}", headers=e.h[ADMIN]).status_code == 422


# --- Revisión vencida (requisito 24) -------------------------------------------


def test_revision_vencida_marca_el_riesgo_y_genera_alerta(db, http_client, e):
    ayer = (utcnow() - timedelta(hours=5, days=1)).date().isoformat()
    r = _riesgo(http_client, e.h[ADMIN], e.c, review_date=ayer)
    assert http_client.get(f"{API}/risks/{r['id']}", headers=e.h[ADMIN]).json()["review_overdue"] is True

    alertas = http_client.get(f"{API}/alerts/active", headers=e.h[ADMIN]).json()
    assert any(a["type"] == "risk_review_overdue" and a["entity_id"] == r["id"] for a in alertas)

    db.get(Risk, r["id"]).review_date = None
    db.commit()
    alertas = http_client.get(f"{API}/alerts/active", headers=e.h[ADMIN]).json()
    assert not any(a["type"] == "risk_review_overdue" and a["entity_id"] == r["id"] for a in alertas)


def test_la_alerta_de_revision_no_cruza_organizaciones(db, http_client, e):
    otra = _escenario(db)
    ayer = (utcnow() - timedelta(hours=5, days=1)).date().isoformat()
    r = _riesgo(http_client, otra.h[ADMIN], otra.c, review_date=ayer)
    alertas = http_client.get(f"{API}/alerts/active", headers=e.h[ADMIN]).json()
    assert not any(a["type"] == "risk_review_overdue" and a["entity_id"] == r["id"] for a in alertas)
