"""Fallas de la auditoría del 24/12/2026: permisos por rol, portal sin empresa y siembra."""

from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

import app.db.seed as siembra
from app.core.lineas import CATALOGO
from app.core.security import hash_password
from app.db.base import Base
from app.db.models.business_line import BusinessLine, UserLine
from app.db.models.client import Client
from app.db.models.client_profile import ClientProfile
from app.db.models.enums import AssignmentType, ProjectStatus, RoleCode, UserStatus
from app.db.models.organization import Organization
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.project_type import ProjectType
from app.db.models.role import Role
from app.db.models.user import User
from tests.conftest import API

CLAVE = "clave-aud-2412"


@pytest.fixture
def e(http_client, db, seed_data):
    marca = uuid4().hex[:8]  # la base de pruebas es una para toda la sesión
    org = Organization(name=f"Org {marca}", slug=f"org-{marca}")
    otra = Organization(name=f"Otra {marca}", slug=f"otra-{marca}")
    db.add_all([org, otra])
    db.flush()

    def persona(nombre, rol, organizacion=org):
        r = db.scalar(select(Role).where(Role.code == rol.value))
        if r is None:
            r = Role(code=rol.value, name=rol.value)
            db.add(r)
            db.flush()
        u = User(organization_id=organizacion.id, role_id=r.id, role_code=rol, full_name=nombre,
                 email=f"{nombre}-{marca}@aud.pe", password_hash=hash_password(CLAVE),
                 status=UserStatus.ACTIVE, is_active=True)
        db.add(u)
        db.flush()
        return u

    miembro, companera, fuera = (persona(n, RoleCode.COLLABORATOR) for n in ("miembro", "companera", "fuera"))
    ajeno = persona("ajeno", RoleCode.COLLABORATOR, otra)
    con, sin = (persona(n, RoleCode.CLIENT) for n in ("con", "sin"))
    empresa = Client(organization_id=org.id, company_name="Empresa aud 2412")
    tipo = ProjectType(name=f"Tipo {marca}", slug=f"tipo-{marca}", is_active=True)
    db.add_all([empresa, tipo])
    db.flush()
    db.add(ClientProfile(client_id=empresa.id, user_id=con.id))
    proyecto = Project(organization_id=org.id, project_type_id=tipo.id, name="Proyecto aud 2412",
                       status=ProjectStatus.PLANNING)
    db.add(proyecto)
    db.flush()
    db.add_all([
        ProjectMember(project_id=proyecto.id, user_id=miembro.id, assignment_type=AssignmentType.MANUAL,
                      can_publish_docs=True),
        ProjectMember(project_id=proyecto.id, user_id=companera.id, assignment_type=AssignmentType.MANUAL),
    ])
    db.commit()

    def entra(u):
        r = http_client.post(f"{API}/auth/login", json={"email": u.email, "password": CLAVE})
        assert r.status_code == 200, r.text
        return {"Authorization": f"Bearer {r.json()['access_token']}"}

    return SimpleNamespace(c=http_client, p=proyecto.id, miembro=miembro, h={
        u.full_name: entra(u) for u in (miembro, fuera, ajeno, con, sin)})


def test_el_colaborador_lee_solo_su_asignacion(e):
    url = f"{API}/project-members"
    r = e.c.get(url, params={"project_id": e.p}, headers=e.h["miembro"])
    assert r.status_code == 200
    assert [(m["user_id"], m["can_publish_docs"]) for m in r.json()] == [(e.miembro.id, True)]
    # Ni el proyecto donde no participa, ni el de otra organización, ni el listado general.
    assert e.c.get(url, params={"project_id": e.p}, headers=e.h["fuera"]).status_code == 404
    assert e.c.get(url, params={"project_id": e.p}, headers=e.h["ajeno"]).status_code == 404
    assert e.c.get(url, headers=e.h["miembro"]).status_code == 403
    assert e.c.get(url, params={"project_id": e.p}, headers=e.h["con"]).status_code == 403


def test_el_portal_sabe_si_la_cuenta_tiene_empresa(e):
    assert e.c.get(f"{API}/navigation/me", headers=e.h["con"]).json()["has_company"] is True
    assert e.c.get(f"{API}/navigation/me", headers=e.h["sin"]).json()["has_company"] is False
    assert "has_company" not in e.c.get(f"{API}/navigation/me", headers=e.h["miembro"]).json()
    r = e.c.post(f"{API}/support-tickets/", headers=e.h["sin"], json={"title": "Algo falla", "priority": "low"})
    assert (r.status_code, r.json()["detail"]) == (403, "Tu cuenta todavía no está vinculada a una empresa")


def test_la_siembra_deja_todo_listo_a_la_primera(monkeypatch):
    monkeypatch.setattr(siembra, "apply_inline_migrations", lambda db: None)
    motor = create_engine("sqlite://")
    Base.metadata.create_all(motor)
    with Session(motor, autoflush=False) as db:
        siembra.seed_initial_data(db)
        vinculados = dict(db.execute(select(User.email, Client.company_name)
                                     .join(ClientProfile, ClientProfile.user_id == User.id)
                                     .join(Client, Client.id == ClientProfile.client_id)).all())
        assert sorted(vinculados.values()) == ["Blue Shield Tech", "Nova Retail", "Orion Logistics"]
        assert len(db.scalars(select(BusinessLine)).all()) == len(CATALOGO)
        assert len(db.scalars(select(UserLine)).all()) == len(CATALOGO)
        siembra.seed_initial_data(db)  # repetirla no duplica
        assert len(db.scalars(select(BusinessLine)).all()) == len(CATALOGO)
        assert not [o.name for o in db.scalars(select(Organization)) if "NinjaSec" in o.name]
    motor.dispose()
