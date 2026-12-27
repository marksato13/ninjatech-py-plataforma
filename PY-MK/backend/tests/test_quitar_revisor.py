"""D-26: quitar a un revisor de una postulación retira el acceso, no la historia."""

from __future__ import annotations

import json
from uuid import uuid4

import pytest
import sqlalchemy as sa

from app.db.models.application_assignment import ApplicationAssignment
from app.db.models.application_event import ApplicationEvent
from app.db.models.audit_log import AuditLog
from app.db.models.business_line import BusinessLine, UserLine
from app.db.models.enums import JobApplicationStatus, RoleCode
from app.db.models.job_application import JobApplication
from app.db.models.organization import Organization
from tests.conftest import API
from tests.work_orders_util import usuario

RUTA = f"{API}/job-applications"


def _org(db, http_client):
    x = uuid4().hex[:8]
    org = Organization(name=f"Quitar {x}", slug=f"quitar-{x}")
    db.add(org)
    db.flush()
    admin, h_admin = usuario(db, http_client, org.id, RoleCode.ADMIN)
    rev, h_rev = usuario(db, http_client, org.id, RoleCode.COLLABORATOR)
    otro, h_otro = usuario(db, http_client, org.id, RoleCode.COLLABORATOR)
    a = JobApplication(full_name=f"Postulante {x}", email=f"q{x}@example.com", organization_id=org.id,
                       status=JobApplicationStatus.INTERVIEW)
    db.add(a)
    db.commit()
    return {"org": org.id, "admin": admin, "h_admin": h_admin, "rev": rev, "h_rev": h_rev, "otro": otro,
            "h_otro": h_otro, "a": a.id}


@pytest.fixture
def o(db, http_client, seed_data):
    o = _org(db, http_client)
    for persona in (o["rev"], o["otro"]):
        r = http_client.post(f"{RUTA}/{o['a']}/assign", json={"reviewer_user_id": persona.id, "role": "interviewer"},
                             headers=o["h_admin"])
        assert r.status_code == 201, r.text
    assert http_client.post(f"{RUTA}/{o['a']}/reviews", json={"score": 4, "recommendation": "approve"},
                            headers=o["h_rev"]).status_code == 201
    assert http_client.post(f"{RUTA}/{o['a']}/notes", json={"note": "Buena entrevista técnica", "visibility": "internal"},
                            headers=o["h_rev"]).status_code == 201
    return o


def _quitar(http_client, o, persona, quien=None):
    return http_client.delete(f"{RUTA}/{o['a']}/assignments/{persona}", headers=quien or o["h_admin"])


def _asignados(db, a):
    db.expire_all()
    return set(db.scalars(sa.select(ApplicationAssignment.reviewer_user_id)
                          .where(ApplicationAssignment.application_id == a)
                          .execution_options(todas_las_lineas=True)))


def test_quitar_retira_el_acceso_y_conserva_notas_evaluaciones_e_historial(http_client, db, o):
    r = _quitar(http_client, o, o["rev"].id)
    assert r.status_code == 200, r.text
    assert [x["reviewer_user_id"] for x in r.json()] == [o["otro"].id]
    # Sin acceso: para quien ya no revisa, la postulación no existe.
    assert http_client.get(f"{RUTA}/{o['a']}", headers=o["h_rev"]).status_code == 404
    assert http_client.post(f"{RUTA}/{o['a']}/notes", json={"note": "otra nota", "visibility": "internal"},
                            headers=o["h_rev"]).status_code == 404
    # Lo que hizo se queda.
    revisiones = http_client.get(f"{RUTA}/{o['a']}/reviews", headers=o["h_admin"]).json()
    assert [(x["reviewer_user_id"], x["score"]) for x in revisiones] == [(o["rev"].id, 4)]
    notas = http_client.get(f"{RUTA}/{o['a']}/notes", headers=o["h_admin"]).json()
    assert [x["note"] for x in notas] == ["Buena entrevista técnica"]
    # Y la retirada queda en el historial y en la auditoría.
    historial = http_client.get(f"{RUTA}/{o['a']}/timeline", headers=o["h_admin"]).json()
    retirada = [e for e in historial if e["event_type"] == "unassignment"]
    assert len(retirada) == 1 and retirada[0]["reviewer_name"] == o["rev"].full_name
    assert json.loads(retirada[0]["payload_json"])["role"] == "interviewer"
    auditoria = db.scalars(sa.select(AuditLog.metadata_json).where(
        AuditLog.organization_id == o["org"], AuditLog.action == "application_assignment_removed")).all()
    assert [json.loads(m) for m in auditoria] == [{"reviewer_user_id": o["rev"].id, "role": "interviewer"}]
    # Volver a asignarlo le devuelve el acceso y su historia sigue ahí.
    assert http_client.post(f"{RUTA}/{o['a']}/assign", json={"reviewer_user_id": o["rev"].id},
                            headers=o["h_admin"]).status_code == 201
    assert http_client.get(f"{RUTA}/{o['a']}/notes", headers=o["h_rev"]).json()[0]["note"] == "Buena entrevista técnica"


def test_quien_no_administra_no_puede_quitar_ni_a_si_mismo(http_client, db, o):
    for quien in (o["h_rev"], o["h_otro"]):
        for persona in (o["rev"].id, o["otro"].id):
            assert _quitar(http_client, o, persona, quien).status_code == 403
    assert _asignados(db, o["a"]) == {o["rev"].id, o["otro"].id}


def test_otra_organizacion_y_lo_que_no_esta_asignado_responden_404_sin_cambiar_nada(http_client, db, o):
    otra = _org(db, http_client)
    assert _quitar(http_client, o, o["rev"].id, otra["h_admin"]).status_code == 404
    assert _quitar(http_client, o, otra["rev"].id).status_code == 404
    assert _quitar(http_client, o, 999_999).status_code == 404
    assert http_client.delete(f"{RUTA}/999999/assignments/{o['rev'].id}", headers=o["h_admin"]).status_code == 404
    assert _asignados(db, o["a"]) == {o["rev"].id, o["otro"].id}
    eventos = db.scalars(sa.select(ApplicationEvent.event_type).where(ApplicationEvent.application_id == o["a"])).all()
    assert "unassignment" not in eventos


def test_un_admin_de_otra_linea_no_quita_revisores(http_client, db, o):
    sec, dev = (BusinessLine(organization_id=o["org"], code=f"{n}-{o['org']}", name=n, family=n, is_active=True)
                for n in ("sec", "dev"))
    db.add_all([sec, dev])
    db.commit()
    db.get(JobApplication, o["a"]).line_id = sec.id
    db.add(UserLine(user_id=o["admin"].id, line_id=dev.id))
    db.commit()
    assert http_client.get(f"{RUTA}/{o['a']}", headers=o["h_admin"]).status_code == 404
    assert _quitar(http_client, o, o["rev"].id).status_code == 404
    assert _asignados(db, o["a"]) == {o["rev"].id, o["otro"].id}
