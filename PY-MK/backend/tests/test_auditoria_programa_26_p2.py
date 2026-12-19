"""26-P2: programa de trabajo de una auditoría sobre objetivos COBIT 2019."""

import pytest
from sqlalchemy import select

from app.db.models.audit_log import AuditLog
from app.db.models.enums import RoleCode
from app.db.models.project_member import ProjectMember
from tests.conftest import API
from tests.test_modulos_por_persona import _escenario

pytestmark = pytest.mark.usefixtures("seed_data")

ADMIN, COLAB, CLIENTE = RoleCode.ADMIN, RoleCode.COLLABORATOR, RoleCode.CLIENT


@pytest.fixture
def e(db):
    return _escenario(db)


def _auditoria(http, e, **extra):
    r = http.post(f"{API}/audits/", headers=e.h[ADMIN], json={
        "client_id": e.c, "title": "Gobierno de TI 2027", "framework": "cobit_2019",
        "audit_type": "internal", "lead_auditor_id": e.u[ADMIN], **extra,
    })
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _prueba(http, e, audit_id, codigo="APO13", **extra):
    return http.post(f"{API}/audits/{audit_id}/program", headers=e.h[ADMIN], json={
        "objective_code": codigo, "procedure": "Revisar la política de seguridad y su última aprobación.", **extra,
    })


def test_catalogo_cobit_tiene_40_objetivos_en_5_dominios(http_client, e):
    r = http_client.get(f"{API}/audits/cobit-objectives", headers=e.h[COLAB])
    assert r.status_code == 200
    objetivos = r.json()
    assert len(objetivos) == 40
    assert {o["domain"] for o in objetivos} == {"EDM", "APO", "BAI", "DSS", "MEA"}
    assert any(o["code"] == "APO13" and o["title"] == "Managed Security" for o in objetivos)
    assert http_client.get(f"{API}/audits/cobit-objectives", headers=e.h[CLIENTE]).status_code == 403


def test_programa_asignacion_resultado_y_avance(db, http_client, e):
    aid = _auditoria(http_client, e)
    assert _prueba(http_client, e, aid, assigned_to=e.u[COLAB]).status_code == 201
    r = _prueba(http_client, e, aid, codigo="dss05")
    assert r.status_code == 201
    programa = r.json()
    assert programa["total"] == 2 and programa["tested"] == 0 and programa["progress_percentage"] == 0
    mia = next(i for i in programa["items"] if i["objective_code"] == "APO13")
    ajena = next(i for i in programa["items"] if i["objective_code"] == "DSS05")
    assert mia["objective_title"] == "Managed Security" and mia["assigned_to_name"]

    # El asignado ve el encargo aunque no sea el líder.
    assert aid in {a["id"] for a in http_client.get(f"{API}/audits/", headers=e.h[COLAB]).json()}

    url = f"{API}/audits/{aid}/program"
    ok = http_client.patch(f"{url}/{mia['id']}", headers=e.h[COLAB],
                           json={"result": "partially_effective", "maturity_level": 2, "notes": "Falta revisión anual."})
    assert ok.status_code == 200, ok.text
    cuerpo = ok.json()
    assert cuerpo["tested"] == 1 and cuerpo["progress_percentage"] == 50.0
    assert cuerpo["by_result"]["partially_effective"] == 1
    hecha = next(i for i in cuerpo["items"] if i["id"] == mia["id"])
    assert hecha["tested_at"] and hecha["maturity_level"] == 2

    assert http_client.patch(f"{url}/{mia['id']}", headers=e.h[COLAB], json={"procedure": "Otro procedimiento distinto"}).status_code == 403
    assert http_client.patch(f"{url}/{ajena['id']}", headers=e.h[COLAB], json={"result": "effective"}).status_code == 403
    assert http_client.patch(f"{url}/{mia['id']}", headers=e.h[COLAB], json={"maturity_level": 6}).status_code == 422
    assert http_client.post(url, headers=e.h[COLAB], json={"objective_code": "APO12", "procedure": "Procedimiento de prueba"}).status_code == 403

    # Volver a «sin probar» borra la fecha.
    atras = http_client.patch(f"{url}/{mia['id']}", headers=e.h[ADMIN], json={"result": "not_tested"}).json()
    assert next(i for i in atras["items"] if i["id"] == mia["id"])["tested_at"] is None

    acciones = {a for a, in db.execute(select(AuditLog.action).where(AuditLog.entity_type == "audits", AuditLog.entity_id == str(aid)))}
    assert {"audit.program_item_added", "audit.program_item_updated"} <= acciones


def test_auditor_asignado_respeta_la_independencia(db, http_client, e):
    aid = _auditoria(http_client, e)
    db.add(ProjectMember(project_id=e.p, user_id=e.u[COLAB]))
    db.commit()
    assert _prueba(http_client, e, aid, assigned_to=e.u[COLAB]).status_code == 422


def test_objetivo_fuera_del_catalogo_y_procedimiento_vacio(http_client, e):
    aid = _auditoria(http_client, e)
    assert _prueba(http_client, e, aid, codigo="XYZ99").status_code == 422
    r = http_client.post(f"{API}/audits/{aid}/program", headers=e.h[ADMIN], json={"objective_code": "APO01", "procedure": "corto"})
    assert r.status_code == 422


def test_una_prueba_con_resultado_no_se_borra(http_client, e):
    aid = _auditoria(http_client, e)
    item = _prueba(http_client, e, aid).json()["items"][0]["id"]
    url = f"{API}/audits/{aid}/program/{item}"
    http_client.patch(url, headers=e.h[ADMIN], json={"result": "effective"})
    assert http_client.delete(url, headers=e.h[ADMIN]).status_code == 422
    http_client.patch(url, headers=e.h[ADMIN], json={"result": "not_tested"})
    borrada = http_client.delete(url, headers=e.h[ADMIN])
    assert borrada.status_code == 200 and borrada.json()["total"] == 0


def test_auditoria_cerrada_no_cambia_su_programa(http_client, e):
    aid = _auditoria(http_client, e)
    item = _prueba(http_client, e, aid).json()["items"][0]["id"]
    http_client.put(f"{API}/audits/{aid}", headers=e.h[ADMIN], json={"status": "closed"})
    assert _prueba(http_client, e, aid, codigo="APO12").status_code == 422
    assert http_client.patch(f"{API}/audits/{aid}/program/{item}", headers=e.h[ADMIN], json={"result": "effective"}).status_code == 422
    assert http_client.get(f"{API}/audits/{aid}/program", headers=e.h[ADMIN]).status_code == 200


def test_otra_organizacion_no_ve_ni_toca_el_programa(db, http_client, e):
    aid = _auditoria(http_client, e)
    otra = _escenario(db)
    assert http_client.get(f"{API}/audits/{aid}/program", headers=otra.h[ADMIN]).status_code == 404
    assert _prueba(http_client, otra, aid).status_code == 404
    assert http_client.post(f"{API}/audits/{aid}/program", headers=e.h[ADMIN], json={
        "objective_code": "APO13", "procedure": "Procedimiento de prueba válido", "assigned_to": otra.u[COLAB],
    }).status_code == 404


def test_colaborador_sin_asignacion_no_ve_el_programa(http_client, e):
    aid = _auditoria(http_client, e)
    _prueba(http_client, e, aid)
    assert http_client.get(f"{API}/audits/{aid}/program", headers=e.h[COLAB]).status_code == 404
