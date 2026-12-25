"""Habilidades que pide un proyecto: no se repiten, se pueden quitar y queda registro."""

from __future__ import annotations

import pytest

from app.db.models.audit_log import AuditLog
from app.db.models.enums import RoleCode, SkillStatus
from app.db.models.project import Project
from app.db.models.skill import Skill
from app.db.models.user_skill import UserSkill
from tests.test_alcance_por_cliente import _org, _usuario, create_access_token

API = "/api/v1"


def _cabecera(usuario, rol):
    return {"Authorization": f"Bearer {create_access_token(usuario.email, extra={'role': rol.value})}"}


@pytest.fixture
def esc(db):
    org, otra = _org(db), _org(db)
    admin, colab = _usuario(db, org, RoleCode.SUPER_ADMIN), _usuario(db, org, RoleCode.COLLABORATOR)
    ajeno = _usuario(db, otra, RoleCode.SUPER_ADMIN)
    proyecto = Project(organization_id=org, name="Red nueva")
    skill = db.query(Skill).filter_by(name="Cortafuegos de prueba").one_or_none() or Skill(name="Cortafuegos de prueba")
    db.add_all([proyecto, skill])
    db.flush()
    db.add(UserSkill(user_id=colab.id, skill_id=skill.id, level="Senior", status=SkillStatus.APPROVED))
    db.commit()
    return {
        "org": org, "p": proyecto.id, "s": skill.id,
        "admin": _cabecera(admin, RoleCode.SUPER_ADMIN), "colab": _cabecera(colab, RoleCode.COLLABORATOR),
        "ajeno": _cabecera(ajeno, RoleCode.SUPER_ADMIN),
    }


def _alta(http_client, esc, quien="admin", **extra):
    return http_client.post(f"{API}/project-requirements", headers=esc[quien],
                            json={"project_id": esc["p"], "skill_id": esc["s"], **extra})


def _lista(http_client, esc):
    return http_client.get(f"{API}/project-requirements?project_id={esc['p']}", headers=esc["admin"]).json()


def test_una_habilidad_no_se_repite_y_el_alta_trae_su_nombre(http_client, esc):
    r = _alta(http_client, esc, level="  Senior ")
    assert r.status_code == 200, r.text
    assert (r.json()["skill_name"], r.json()["level"]) == ("Cortafuegos de prueba", "Senior")
    repetida = _alta(http_client, esc)
    assert repetida.status_code == 409
    assert repetida.json()["detail"] == "El proyecto ya pide esa habilidad"
    assert len(_lista(http_client, esc)) == 1


def test_un_nivel_demasiado_largo_se_rechaza(http_client, esc):
    assert _alta(http_client, esc, level="x" * 51).status_code == 422
    assert _lista(http_client, esc) == []


def test_quitar_la_habilidad_y_recalcular_borra_sus_recomendaciones(http_client, db, esc):
    recomendar = f"{API}/project-recommendations?project_id={esc['p']}&refresh=true"
    req = _alta(http_client, esc).json()["id"]
    assert len(http_client.get(recomendar, headers=esc["admin"]).json()) == 1
    assert http_client.delete(f"{API}/project-requirements/{req}", headers=esc["admin"]).status_code == 204
    assert _lista(http_client, esc) == []
    assert http_client.get(recomendar, headers=esc["admin"]).json() == []
    acciones = {a.action for a in db.query(AuditLog).filter_by(organization_id=esc["org"], entity_id=str(esc["p"]))}
    assert {"project.skill_added", "project.skill_removed"} <= acciones


def test_quitar_exige_administracion_y_no_alcanza_a_otra_organizacion(http_client, esc):
    req = _alta(http_client, esc).json()["id"]
    url = f"{API}/project-requirements/{req}"
    assert http_client.delete(url, headers=esc["ajeno"]).status_code == 404
    assert http_client.delete(url, headers=esc["colab"]).status_code == 403
    assert http_client.delete(url).status_code == 401
    assert len(_lista(http_client, esc)) == 1