"""#106: borrar un usuario con datos responde 409 y no toca nada."""

from __future__ import annotations

from uuid import uuid4

import pytest
from sqlalchemy.exc import IntegrityError

from app.core.security import create_access_token
from app.db.models.audit_log import AuditLog
from app.db.models.enums import RoleCode, UserStatus
from app.db.models.organization import Organization
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.user import User
from app.modules.users.services.user_service import _tiene_datos
from tests.conftest import API

pytestmark = pytest.mark.usefixtures("seed_data")


def _usuario(db, org_id, role_id, rol=RoleCode.COLLABORATOR) -> User:
    u = User(organization_id=org_id, role_id=role_id, role_code=rol, full_name="Persona de prueba",
             email=f"borrado-{uuid4().hex[:10]}@ninjasec.local", password_hash="x",
             status=UserStatus.ACTIVE, is_active=True)
    db.add(u)
    db.commit()
    return u


@pytest.fixture
def base(db, seed_data):
    rol = db.query(User).filter_by(email="test-collab@ninjasec.local").one().role_id
    jefe = _usuario(db, seed_data["org"].id, rol, RoleCode.SUPER_ADMIN)
    token = create_access_token(jefe.email, extra={"role": "super_admin"})
    return seed_data["org"].id, rol, {"Authorization": f"Bearer {token}"}


def _borrados(db):
    return db.query(AuditLog).filter_by(action="user.deleted", entity_id=None).count()


def test_sin_referencias_se_borra_y_se_audita(db, http_client, base):
    org, rol, h = base
    uid = _usuario(db, org, rol).id
    before = _borrados(db)
    assert http_client.delete(f"{API}/users/{uid}", headers=h).status_code == 200
    db.expire_all()
    assert db.get(User, uid) is None and _borrados(db) == before + 1


def test_con_un_dato_obligatorio_409(db, http_client, base):
    org, rol, h = base
    u = _usuario(db, org, rol)
    p = Project(organization_id=org, name="P")
    db.add(p)
    db.flush()
    db.add(ProjectMember(project_id=p.id, user_id=u.id))
    db.commit()
    before = _borrados(db)
    r = http_client.delete(f"{API}/users/{u.id}", headers=h)
    assert r.status_code == 409 and "Desactívalo" in r.text
    db.expire_all()
    assert db.get(User, u.id) is not None and _borrados(db) == before
    assert db.query(ProjectMember).filter_by(user_id=u.id).count() == 1


def test_no_se_pierde_quien_hizo_cada_cosa(db, http_client, base):
    org, rol, h = base
    u = _usuario(db, org, rol)
    log = AuditLog(organization_id=org, user_id=u.id, action="x", entity_type="x")
    db.add(log)
    db.commit()
    assert http_client.delete(f"{API}/users/{u.id}", headers=h).status_code == 409
    db.expire_all()
    assert db.get(AuditLog, log.id).user_id == u.id


def test_baja_inactiva_conserva_eventos_y_libera_correo(db, http_client, base):
    from app.core.config import settings
    from app.core.time_utils import utcnow

    org, rol, h = base
    u = _usuario(db, org, rol)
    uid, email = u.id, u.email
    u.is_active = False
    # El botón Desactivar cambia is_active y mantiene el estado anterior.
    u.last_login_at = utcnow()
    actor_log = AuditLog(organization_id=org, user_id=uid, action="login",
                         entity_type="auth", metadata_json='{"identidad":"Persona de prueba"}')
    subject_log = AuditLog(organization_id=org, action="user.updated", entity_type="users",
                           entity_id=str(uid), metadata_json='{"correo":"' + email + '"}')
    other_log = AuditLog(organization_id=org, action="project.updated", entity_type="projects",
                         entity_id=str(uid), metadata_json='{"estado":"pendiente"}')
    db.add_all([actor_log, subject_log, other_log])
    db.commit()
    log_ids = actor_log.id, subject_log.id, other_log.id
    legacy_headers = {"Authorization": "Bearer " + create_access_token(email)}
    assert http_client.delete(f"{API}/users/{uid}", headers=h).status_code == 200
    db.expire_all()
    assert db.get(User, uid) is None
    actor, subject, other = [db.get(AuditLog, i) for i in log_ids]
    assert actor.action == "login" and actor.user_id is None and actor.metadata_json is None
    assert subject.action == "user.updated" and subject.entity_id is None and subject.metadata_json is None
    assert other.entity_id == str(uid) and other.metadata_json == '{"estado":"pendiente"}'
    replacement = _usuario(db, org, rol)
    replacement.email = email
    db.commit()
    current_headers = {"Authorization": "Bearer " + create_access_token(email, extra={"uid": replacement.id})}
    from unittest.mock import patch
    with patch.object(settings, "is_production", True):
        assert http_client.get(f"{API}/auth/me", headers=legacy_headers).status_code == 401
        assert http_client.get(f"{API}/auth/me", headers=current_headers).status_code == 200


def test_si_la_base_lo_rechaza_tambien_409(db, http_client, base, monkeypatch):
    org, rol, h = base
    uid = _usuario(db, org, rol).id

    before = _borrados(db)

    def falla():
        raise IntegrityError("x", {}, Exception())

    with monkeypatch.context() as m:
        m.setattr(db, "commit", falla)
        r = http_client.delete(f"{API}/users/{uid}", headers=h)
    assert r.status_code == 409
    db.expire_all()
    assert db.get(User, uid) is not None and _borrados(db) == before


def test_otra_organizacion_404(db, http_client, base):
    _, rol, h = base
    o = Organization(name=f"Otra {uuid4().hex[:6]}", slug=f"o-{uuid4().hex[:6]}")
    db.add(o)
    db.flush()
    uid = _usuario(db, o.id, rol).id
    assert http_client.delete(f"{API}/users/{uid}", headers=h).status_code == 404
    db.expire_all()
    assert db.get(User, uid) is not None


def test_un_admin_no_borra(db, http_client, base, admin_token):
    org, rol, _ = base
    uid = _usuario(db, org, rol).id
    assert http_client.delete(f"{API}/users/{uid}", headers={"Authorization": f"Bearer {admin_token}"}).status_code == 403
    assert _tiene_datos(db, uid) is False
