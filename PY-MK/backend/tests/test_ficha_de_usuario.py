"""La ficha de una cuenta: correo único sin mirar mayúsculas, límites con motivo y rastro de lo que cambió."""

from __future__ import annotations

import json
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.core.security import create_access_token, hash_password
from app.db.models.audit_log import AuditLog
from app.db.models.enums import RoleCode, UserStatus
from app.db.models.organization import Organization
from app.db.models.role import Role
from app.db.models.user import User
from tests.conftest import API

pytestmark = pytest.mark.usefixtures("seed_data")
CLAVE = "Solo-Fixture-12345!"


@pytest.fixture
def e(db):
    marca = uuid4().hex[:10]
    org = Organization(name=f"Fichas {marca}", slug=f"fichas-{marca}")
    db.add(org)
    db.flush()
    roles = {r.code: r.id for r in db.query(Role).all()}
    otro = next(iter(roles.values()))

    def persona(rol: RoleCode, correo: str | None = None) -> User:
        u = User(organization_id=org.id, role_id=roles.get(rol.value, otro), role_code=rol, full_name=rol.value,
                 email=correo or f"{rol.value}-{uuid4().hex[:8]}@example.test", password_hash=hash_password(CLAVE),
                 status=UserStatus.ACTIVE, is_active=True)
        db.add(u)
        db.commit()
        return u

    def h(u: User) -> dict:
        return {"Authorization": f"Bearer {create_access_token(u.email, extra={'role': u.role_code.value})}"}

    jefe = persona(RoleCode.SUPER_ADMIN)
    return SimpleNamespace(org=org.id, persona=persona, h=h, jefe=jefe, hj=h(jefe))


def _alta(c, e, **cambio):
    return c.post(f"{API}/users/", headers=e.hj, json={
        "organization_id": e.org, "role_code": "collaborator", "full_name": "Persona", "password": CLAVE,
        "email": f"alta-{uuid4().hex[:8]}@example.test", **cambio})


def test_el_correo_se_guarda_en_minusculas_y_no_se_repite(http_client, e):
    marca = uuid4().hex[:8]
    r = _alta(http_client, e, email=f"Ana.{marca}@Example.TEST")
    assert r.status_code == 201 and r.json()["email"] == f"ana.{marca}@example.test"
    r = _alta(http_client, e, email=f"ANA.{marca}@example.test")
    assert r.status_code == 400 and "ya está registrado" in r.text


def test_tampoco_choca_con_una_cuenta_antigua_en_mayusculas(http_client, e):
    marca = uuid4().hex[:8]
    e.persona(RoleCode.CLIENT, f"Vieja.{marca}@example.test")
    assert _alta(http_client, e, email=f"vieja.{marca}@example.test").status_code == 400


def _entra(c, correo, clave=CLAVE):
    return c.post(f"{API}/auth/login", json={"email": correo, "password": clave}).status_code


def test_se_entra_sin_importar_las_mayusculas(http_client, e):
    marca = uuid4().hex[:8]
    e.persona(RoleCode.CLIENT, f"Mixta.{marca}@example.test")
    assert _entra(http_client, f"mixta.{marca}@example.test") == 200
    assert _entra(http_client, f"mixta.{marca}@example.test", "otra-clave-123") == 401


def test_dos_cuentas_antiguas_iguales_no_se_confunden(http_client, e):
    marca = uuid4().hex[:8]
    e.persona(RoleCode.CLIENT, f"Doble.{marca}@example.test")
    e.persona(RoleCode.CLIENT, f"DOBLE.{marca}@example.test")
    assert _entra(http_client, f"doble.{marca}@example.test") == 401
    assert _entra(http_client, f"Doble.{marca}@example.test") == 200


@pytest.mark.parametrize(("cambio", "motivo"), [
    ({"full_name": "   "}, "Escribe el nombre"),
    ({"full_name": "n" * 151}, "150 caracteres"),
    ({"email": "sin-arroba"}, "correo válido"),
    ({"email": "a" * 180 + "@example.test"}, "180 caracteres"),
    ({"job_title": "c" * 121}, "120 caracteres"),
])
def test_el_alta_explica_por_que_no_vale(http_client, e, cambio, motivo):
    r = _alta(http_client, e, **cambio)
    assert r.status_code == 422 and motivo in r.text


def test_editar_tampoco_deja_el_nombre_vacio(db, http_client, e):
    u = e.persona(RoleCode.COLLABORATOR)
    for cambio in ({"full_name": " "}, {"full_name": "n" * 151}, {"job_title": "c" * 121}):
        assert http_client.put(f"{API}/users/{u.id}", headers=e.hj, json=cambio).status_code == 422
    db.expire_all()
    assert db.get(User, u.id).full_name == "collaborator"
    assert http_client.put(f"{API}/users/{u.id}", headers=e.hj, json={"job_title": " "}).json()["job_title"] is None


def test_nadie_se_desactiva_a_si_mismo(db, http_client, e):
    e.persona(RoleCode.SUPER_ADMIN)  # no es el último: el motivo es otro
    admin = e.persona(RoleCode.ADMIN)
    for u in (e.jefe, admin):
        r = http_client.put(f"{API}/users/{u.id}", headers=e.h(u), json={"is_active": False})
        assert r.status_code == 409 and "tu propia cuenta" in r.text
    db.expire_all()
    assert e.jefe.is_active and admin.is_active


def test_la_auditoria_dice_que_cambio_sin_copiar_datos_personales(db, http_client, e):
    u = e.persona(RoleCode.CLIENT)
    r = http_client.put(f"{API}/users/{u.id}", headers=e.hj, json={
        "full_name": "Nombre Nuevo", "role_code": "admin", "is_active": True})
    assert r.status_code == 200
    fila = db.query(AuditLog).filter_by(organization_id=e.org, action="user.updated", entity_id=str(u.id)).one()
    assert json.loads(fila.metadata_json) == {
        "fields": ["full_name", "role_code"], "role_code": {"before": "client", "after": "admin"}}