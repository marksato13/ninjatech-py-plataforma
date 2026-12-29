"""Los vínculos del catálogo respetan el alcance y no modifican los perfiles."""

from uuid import uuid4

import pytest

from app.db.models.audit_log import AuditLog
from app.db.models.enums import RoleCode, SkillStatus
from app.db.models.skill import Skill
from app.db.models.user import User
from app.db.models.user_skill import UserSkill
from tests.conftest import API
from tests.test_modulos_por_persona import AD, CL, CO, SA, _apagar, _escenario


pytestmark = pytest.mark.usefixtures("seed_data")
PARTNER = RoleCode.PARTNER


@pytest.fixture
def setup(db):
    org = _escenario(db)
    skill = Skill(name=f"Prueba de catálogo {uuid4().hex}")
    db.add(skill)
    db.flush()
    db.add_all([
        UserSkill(user_id=org.u[CO], skill_id=skill.id, level="3", status=SkillStatus.APPROVED),
        UserSkill(user_id=org.u[CO], skill_id=skill.id, level="5", status=SkillStatus.PENDING),
    ])
    db.commit()
    return org, skill.id, f"{API}/services/{org.s}/capabilities"


def test_capacidades_ciclo_completo(http_client, db, setup):
    org, skill_id, base = setup
    headers = org.h[SA]
    skill = f"{base}/skills/{skill_id}"
    assert http_client.put(skill, json={"minimum_level": 0}, headers=headers).status_code == 422
    for _ in range(2):
        assert http_client.put(skill, json={"minimum_level": 4}, headers=headers).status_code == 204
    for role in (SA, AD, CO, PARTNER):
        profile = f"{base}/profiles/{org.u[role]}"
        for _ in range(2):
            assert http_client.put(profile, headers=headers).status_code == 204

    data = http_client.get(base, headers=headers).json()
    assert next(s for s in data["skills"] if s["id"] == skill_id)["minimum_level"] == 4
    assert {p["id"] for p in data["profiles"] if p["linked"]} == {org.u[r] for r in (SA, AD, CO, PARTNER)}
    assert next(p for p in data["profiles"] if p["id"] == org.u[CO])["approved_levels"] == {str(skill_id): 3}
    assert match_audits(db, org.org, "service.skill_linked") == 1
    assert match_audits(db, org.org, "service.provider_linked") == 4
    assert http_client.put(skill, json={"minimum_level": 2}, headers=headers).status_code == 204
    assert next(s for s in http_client.get(base, headers=headers).json()["skills"] if s["id"] == skill_id)["minimum_level"] == 2

    profile = f"{base}/profiles/{org.u[CO]}"
    for route in (profile, skill):
        for _ in range(2):
            assert http_client.delete(route, headers=headers).status_code == 204
    data = http_client.get(base, headers=headers).json()
    assert next(s for s in data["skills"] if s["id"] == skill_id)["minimum_level"] is None
    assert not next(p for p in data["profiles"] if p["id"] == org.u[CO])["linked"]
    assert match_audits(db, org.org, "service.skill_unlinked") == 1
    assert match_audits(db, org.org, "service.provider_unlinked") == 1
    assert db.get(User, org.u[CO]).role_code == CO
    assert db.query(UserSkill).filter_by(user_id=org.u[CO], skill_id=skill_id).count() == 2


def match_audits(db, organization_id, action):
    return db.query(AuditLog).filter_by(organization_id=organization_id, action=action).count()


def test_capacidades_permisos_y_organizacion(http_client, db, setup):
    org, skill_id, base = setup
    other = _escenario(db)
    skill = f"{base}/skills/{skill_id}"
    assert http_client.get(base).status_code == 401
    for role in (CO, CL, PARTNER):
        assert http_client.get(base, headers=org.h[role]).status_code == 403
        assert http_client.put(skill, json={"minimum_level": 4}, headers=org.h[role]).status_code == 403
    assert http_client.get(base, headers=other.h[SA]).status_code == 404
    for uid in (other.u[CO], org.u[CL]):
        assert http_client.put(f"{base}/profiles/{uid}", headers=org.h[SA]).status_code == 404
    db.get(User, org.u[PARTNER]).is_active = False
    db.commit()
    assert http_client.put(f"{base}/profiles/{org.u[PARTNER]}", headers=org.h[SA]).status_code == 404

    assert _apagar(http_client, org, AD, "users").status_code == 200
    read = http_client.get(base, headers=org.h[AD])
    assert read.status_code == 200
    assert read.json()["profiles"] is None
    assert http_client.put(f"{base}/profiles/{org.u[CO]}", headers=org.h[AD]).status_code == 403
    assert _apagar(http_client, org, AD, "services").status_code == 200
    assert http_client.get(base, headers=org.h[AD]).status_code == 403


@pytest.mark.parametrize("role", [CO, PARTNER])
def test_servicios_propios_solo_activos_y_sin_datos_comerciales(http_client, db, setup, role):
    from app.db.models.service import Service

    org, skill_id, base = setup
    mine = f"{API}/services/my-capabilities"
    profile = f"{base}/profiles/{org.u[role]}"
    assert http_client.get(mine, headers=org.h[role]).json() == []
    assert http_client.put(profile, headers=org.h[SA]).status_code == 204
    assert http_client.put(f"{base}/skills/{skill_id}", json={"minimum_level": 4}, headers=org.h[SA]).status_code == 204
    service = db.get(Service, org.s)
    service.is_public = False
    db.commit()
    assert http_client.get(mine, headers=org.h[role]).json() == [{
        "id": org.s, "title": service.title, "requirements": [{
            "name": db.get(Skill, skill_id).name, "minimum_level": 4,
            "approved_level": 3 if role == CO else None,
        }],
    }]
    stranger = PARTNER if role == CO else CO
    assert http_client.get(mine, headers=org.h[stranger]).json() == []
    assert http_client.get(mine, headers=_escenario(db).h[role]).json() == []
    for denied in (CL, AD, SA):
        assert http_client.get(mine, headers=org.h[denied]).status_code == 403
    service.active = False
    db.commit()
    assert http_client.get(mine, headers=org.h[role]).json() == []
    service.active = True
    db.commit()
    assert http_client.delete(profile, headers=org.h[SA]).status_code == 204
    assert http_client.get(mine, headers=org.h[role]).json() == []

def test_aliado_sin_contrato_ve_servicios_sin_habilitar_proyectos(http_client, setup):
    org, _, base = setup
    headers = org.h[PARTNER]
    profile = f"{base}/profiles/{org.u[PARTNER]}"
    assert http_client.put(profile, headers=org.h[SA]).status_code == 204
    menu = http_client.get(f"{API}/navigation/me", headers=headers).json()
    assert menu["portal"] == [] and menu["lines"] == {}
    assert menu["personal_services_only"] is True
    assert http_client.get(f"{API}/services/my-capabilities", headers=headers).json()[0]["id"] == org.s
    assert http_client.get(f"{API}/alliances/projects", headers=headers).json() == []
    assert http_client.delete(profile, headers=org.h[SA]).status_code == 204
    assert not http_client.get(f"{API}/navigation/me", headers=headers).json().get("personal_services_only")
    assert http_client.get(f"{API}/services/my-capabilities", headers=headers).json() == []
