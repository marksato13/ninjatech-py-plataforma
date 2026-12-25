"""Equipos guardados: se crean, se previsualizan y se confirman en un proyecto."""

from __future__ import annotations

from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.core.security import create_access_token
from app.db.models.audit_log import AuditLog
from app.db.models.business_line import BusinessLine, UserLine
from app.db.models.enums import RoleCode, UserStatus
from app.db.models.organization import Organization
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.role import Role
from app.db.models.user import User
from tests.conftest import API

pytestmark = pytest.mark.usefixtures("seed_data")


def _persona(db, org, rol, nombre, linea=None, activa=True):
    fila = db.query(Role).filter_by(code=rol.value).first()
    if fila is None:
        fila = Role(code=rol.value, name=rol.value)
        db.add(fila)
        db.flush()
    u = User(organization_id=org.id, role_id=fila.id, role_code=rol, full_name=nombre, password_hash="x",
             email=f"eq-{uuid4().hex[:10]}@example.com", is_active=activa, status=UserStatus.ACTIVE)
    db.add(u)
    db.flush()
    if linea is not None:
        db.add(UserLine(user_id=u.id, line_id=linea.id))
    return u


def _sesion(u):
    return {"Authorization": f"Bearer {create_access_token(u.email, extra={'role': u.role_code.value})}"}


@pytest.fixture
def e(db):
    x = uuid4().hex[:8]
    org, ajena = (Organization(name=f"{n} {x}", slug=f"{n}-{x}") for n in ("equipos", "ajena"))
    db.add_all([org, ajena])
    db.flush()
    dev, sec = (BusinessLine(organization_id=org.id, code=f"{n}-{x}", name=n, family=n, is_active=True) for n in ("dev", "sec"))
    db.add_all([dev, sec])
    db.flush()
    admin = _persona(db, org, RoleCode.ADMIN, "Admin", dev)
    de_sec = _persona(db, org, RoleCode.ADMIN, "Otra línea", sec)
    ana, beto, baja = (_persona(db, org, RoleCode.COLLABORATOR, n, dev, n != "Baja") for n in ("Ana", "Beto", "Baja"))
    fuera = _persona(db, ajena, RoleCode.SUPER_ADMIN, "Ajena")
    cliente = _persona(db, org, RoleCode.CLIENT, "Cliente")
    p = Project(organization_id=org.id, name="Proyecto", line_id=dev.id)
    db.add(p)
    db.commit()
    return SimpleNamespace(org=org.id, admin=_sesion(admin), sec=_sesion(de_sec), colaborador=_sesion(ana), ajena=_sesion(fuera),
                           ana=ana.id, beto=beto.id, baja=baja.id, fuera=fuera.id, cliente=cliente.id, proyecto=p.id)


def _equipo(c, e, *ids):
    r = c.post(f"{API}/project-teams", json={"name": "Base", "user_ids": list(ids)}, headers=e.admin)
    assert r.status_code == 200, r.text
    return r.json()["id"]


def _vista(c, e, equipo, sesion=None):
    return c.post(f"{API}/projects/{e.proyecto}/team-preview", json={"team_id": equipo}, headers=sesion or e.admin)


def _confirmar(c, e, equipo, ficha, ids, pedido=None, sesion=None):
    return c.post(f"{API}/projects/{e.proyecto}/team-confirmation", headers=sesion or e.admin, json={
        "team_id": equipo, "user_ids": ids, "preview_token": ficha, "request_id": pedido or str(uuid4())})


def _miembros(db, e):
    db.expire_all()
    return sorted(m.user_id for m in db.query(ProjectMember).filter_by(project_id=e.proyecto))


def test_se_crea_y_solo_lo_lista_su_organizacion(http_client, db, e):
    equipo = _equipo(http_client, e, e.ana, e.beto, e.ana)
    assert http_client.get(f"{API}/project-teams", headers=e.admin).json() == [{"id": equipo, "name": "Base"}]
    assert http_client.get(f"{API}/project-teams", headers=e.ajena).json() == []
    assert http_client.get(f"{API}/project-teams", headers=e.colaborador).status_code == 403
    assert db.query(AuditLog).filter_by(organization_id=e.org, action="project.team_created").count() == 1


@pytest.mark.parametrize("quien", ["fuera", "cliente", "baja"])
def test_no_se_crea_con_quien_no_esta_disponible(http_client, e, quien):
    r = http_client.post(f"{API}/project-teams", json={"name": "Base", "user_ids": [e.ana, getattr(e, quien)]}, headers=e.admin)
    assert r.status_code == 404, r.text


def test_se_previsualiza_y_se_confirma_una_sola_vez(http_client, db, e):
    equipo = _equipo(http_client, e, e.ana, e.beto)
    vista = _vista(http_client, e, equipo).json()
    assert {m["user_id"]: m["status"] for m in vista["members"]} == {e.ana: "eligible", e.beto: "eligible"}
    assert _miembros(db, e) == []

    pedido = str(uuid4())
    for _ in range(2):  # repetir el mismo envío devuelve lo mismo y no duplica
        r = _confirmar(http_client, e, equipo, vista["preview_token"], [e.ana], pedido)
        assert (r.status_code, r.json()) == (200, {"added_user_ids": [e.ana]})
    assert _miembros(db, e) == [e.ana]
    assert db.query(AuditLog).filter_by(organization_id=e.org, action="project.team_added").count() == 1
    assert _confirmar(http_client, e, equipo, vista["preview_token"], [e.beto], pedido).status_code == 409

    despues = _vista(http_client, e, equipo).json()
    assert {m["user_id"]: m["status"] for m in despues["members"]} == {e.ana: "present", e.beto: "eligible"}


def test_si_el_proyecto_cambia_hay_que_volver_a_revisar(http_client, db, e):
    equipo = _equipo(http_client, e, e.ana, e.beto)
    ficha = _vista(http_client, e, equipo).json()["preview_token"]
    db.add(ProjectMember(project_id=e.proyecto, user_id=e.beto))
    db.commit()
    assert _confirmar(http_client, e, equipo, ficha, [e.ana]).status_code == 409
    assert _confirmar(http_client, e, equipo, "0" * 64, [e.ana]).status_code == 409
    assert _miembros(db, e) == [e.beto]


def test_no_se_confirma_a_alguien_que_no_es_del_equipo(http_client, db, e):
    equipo = _equipo(http_client, e, e.ana)
    ficha = _vista(http_client, e, equipo).json()["preview_token"]
    assert _confirmar(http_client, e, equipo, ficha, [e.beto]).status_code == 404
    assert _miembros(db, e) == []


def test_otra_linea_y_otra_organizacion_no_lo_gestionan(http_client, db, e):
    equipo = _equipo(http_client, e, e.ana)
    ficha = _vista(http_client, e, equipo).json()["preview_token"]
    for sesion, codigos in ((e.ajena, {404}), (e.sec, {403, 404}), (e.colaborador, {403})):
        assert _vista(http_client, e, equipo, sesion).status_code in codigos
        assert _confirmar(http_client, e, equipo, ficha, [e.ana], sesion=sesion).status_code in codigos
    assert _miembros(db, e) == []
