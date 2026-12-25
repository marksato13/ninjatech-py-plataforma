"""La ficha de una postulación: nombres visibles, revisores, enlaces y permisos."""

from __future__ import annotations

import json
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.core.security import create_access_token
from app.db.models.audit_log import AuditLog
from app.db.models.enums import JobApplicationStatus, RoleCode, UserStatus
from app.db.models.job_application import JobApplication
from app.db.models.organization import Organization
from app.db.models.role import Role
from app.db.models.user import User
from tests.conftest import API

pytestmark = pytest.mark.usefixtures("seed_data")
RUTA = f"{API}/job-applications"


def _persona(db, org, rol, nombre, activa=True):
    fila = db.query(Role).filter_by(code=rol.value).first()
    if fila is None:
        fila = Role(code=rol.value, name=rol.value)
        db.add(fila)
        db.flush()
    u = User(organization_id=org, role_id=fila.id, role_code=rol, full_name=nombre, password_hash="x", is_active=activa,
             email=f"f-{uuid4().hex[:10]}@example.com", status=UserStatus.ACTIVE if activa else UserStatus.INACTIVE)
    db.add(u)
    db.flush()
    return u


@pytest.fixture
def e(db):
    x = uuid4().hex[:8]
    org = Organization(name=f"F {x}", slug=f"f-{x}")
    db.add(org)
    db.flush()
    jefa = _persona(db, org.id, RoleCode.SUPER_ADMIN, "Jefa Uno")
    rev = _persona(db, org.id, RoleCode.COLLABORATOR, "Revisa Dos")
    baja = _persona(db, org.id, RoleCode.COLLABORATOR, "De Baja", activa=False)
    ap = JobApplication(organization_id=org.id, full_name="Postula", email=f"p-{x}@example.com", status=JobApplicationStatus.NEW)
    db.add(ap)
    db.commit()
    h = {n: {"Authorization": f"Bearer {create_access_token(u.email, extra={'role': u.role_code.value})}"}
         for n, u in (("jefa", jefa), ("rev", rev))}
    return SimpleNamespace(url=f"{RUTA}/{ap.id}", id=ap.id, h=h, jefa=jefa.id, rev=rev.id, baja=baja.id)


def _asignar(c, e, quien, rol="reviewer"):
    return c.post(f"{e.url}/assign", json={"reviewer_user_id": quien, "role": rol}, headers=e.h["jefa"])


def test_el_revisor_ve_nombres_y_no_numeros(http_client, e):
    assert _asignar(http_client, e, e.rev).status_code == 201
    for ruta, cuerpo in (("reviews", {"score": 4, "recommendation": "approve"}), ("notes", {"note": "Buen perfil"}),
                         ("attachments", {"file_url": "https://example.com/a.pdf"})):
        assert http_client.post(f"{e.url}/{ruta}", json=cuerpo, headers=e.h["jefa"]).status_code == 201
    ver = lambda ruta: http_client.get(f"{e.url}/{ruta}", headers=e.h["rev"]).json()  # noqa: E731
    assert ver("assignments")[0]["reviewer_name"] == "Revisa Dos"
    assert ver("reviews")[0]["reviewer_name"] == "Jefa Uno"
    assert ver("notes")[0]["author_name"] == "Jefa Uno"
    assert ver("attachments")[0]["uploaded_by_name"] == "Jefa Uno"
    eventos = {x["event_type"]: x for x in ver("timeline")}
    assert eventos["assignment"]["actor_name"] == "Jefa Uno"
    assert eventos["assignment"]["reviewer_name"] == "Revisa Dos"
    assert eventos["note"]["reviewer_name"] is None


def test_no_se_nombra_a_nadie_de_otra_organizacion(http_client, db, e):
    x = uuid4().hex[:8]
    otra = Organization(name=f"Otra {x}", slug=f"o-{x}")
    db.add(otra)
    db.flush()
    ajena = _persona(db, otra.id, RoleCode.COLLABORATOR, "Persona Ajena")
    from app.db.models.application_assignment import ApplicationAssignment
    db.add(ApplicationAssignment(application_id=e.id, reviewer_user_id=ajena.id, assigned_by_user_id=e.jefa, role="reviewer"))
    db.commit()
    fila = http_client.get(f"{e.url}/assignments", headers=e.h["jefa"]).json()[0]
    assert fila["reviewer_name"] is None


def test_volver_a_asignar_cambia_el_rol_y_lo_registra(http_client, db, e):
    primera = _asignar(http_client, e, e.rev).json()
    segunda = _asignar(http_client, e, e.rev, "interviewer")
    assert segunda.status_code == 201, segunda.text
    assert (segunda.json()["id"], segunda.json()["role"]) == (primera["id"], "interviewer")
    assert [x["role"] for x in http_client.get(f"{e.url}/assignments", headers=e.h["jefa"]).json()] == ["interviewer"]
    # Repetir lo mismo no añade historial.
    assert _asignar(http_client, e, e.rev, "interviewer").status_code == 201
    eventos = [x for x in http_client.get(f"{e.url}/timeline", headers=e.h["jefa"]).json() if x["event_type"] == "assignment"]
    assert [json.loads(x["payload_json"])["role"] for x in eventos] == ["reviewer", "interviewer"]
    registro = list(db.scalars(select(AuditLog).where(AuditLog.action == "application_assignment_updated",
                                                      AuditLog.user_id == e.jefa).order_by(AuditLog.id)))[-1]
    assert json.loads(registro.metadata_json) == {"reviewer_user_id": e.rev, "from": "reviewer", "to": "interviewer"}


def test_no_se_asigna_a_una_cuenta_inactiva(http_client, e):
    r = _asignar(http_client, e, e.baja)
    assert r.status_code == 422 and "inactiva" in r.json()["detail"]
    assert http_client.get(f"{e.url}/assignments", headers=e.h["jefa"]).json() == []


@pytest.mark.parametrize("enlace", ["archivo.pdf", "www.example.com/cv", "ftp://example.com/cv", "https://", "https://exa mple.com/a"])
def test_un_enlace_que_no_abre_se_rechaza_con_motivo(http_client, e, enlace):
    r = http_client.post(f"{e.url}/attachments", json={"file_url": enlace}, headers=e.h["jefa"])
    assert r.status_code == 422 and "https://" in r.json()["detail"], r.text
    assert http_client.get(f"{e.url}/attachments", headers=e.h["jefa"]).json() == []


def test_el_formulario_publico_exige_enlaces_web(http_client, monkeypatch):
    monkeypatch.setattr("app.modules.recruitment.services.application_service.avisar_postulacion_nueva", lambda **_: None)
    datos = {"full_name": "Publica", "email": f"x{uuid4().hex[:8]}@example.com"}
    r = http_client.post(f"{RUTA}/", json={**datos, "portfolio_url": "mi-portafolio"})
    assert r.status_code == 422 and "https://" in r.json()["detail"], r.text
    r = http_client.post(f"{RUTA}/", json={**datos, "cv_url": "", "portfolio_url": "https://example.com/yo"})
    assert r.status_code == 201, r.text
    assert (r.json()["cv_url"], r.json()["portfolio_url"]) == (None, "https://example.com/yo")


@pytest.mark.parametrize("estado", [JobApplicationStatus.OFFER, JobApplicationStatus.HIRED])
def test_un_revisor_no_deshace_una_oferta_ni_una_contratacion(http_client, db, e, estado):
    assert _asignar(http_client, e, e.rev).status_code == 201
    assert http_client.patch(e.url, json={"status": "screening"}, headers=e.h["rev"]).status_code == 200
    db.get(JobApplication, e.id).status = estado
    db.commit()
    assert http_client.patch(e.url, json={"status": "rejected"}, headers=e.h["rev"]).status_code == 403
    assert http_client.get(e.url, headers=e.h["jefa"]).json()["status"] == estado.value


def test_el_filtro_por_rol_encuentra_una_parte_del_nombre(http_client, db, e):
    db.get(JobApplication, e.id).desired_role = "Analista SOC"
    db.commit()
    ver = lambda q: {x["id"] for x in http_client.get(f"{RUTA}/", params={"desired_role": q}, headers=e.h["jefa"]).json()}  # noqa: E731
    assert ver("analista") == ver(" soc ") == {e.id}
    assert ver("%") == ver("diseño") == set()
