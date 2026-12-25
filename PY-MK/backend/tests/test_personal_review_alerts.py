"""17-P-06. El aviso es personal aunque el perfil tenga vista de equipo."""
from datetime import datetime, timedelta
from importlib import import_module

import pytest

from app.db.models.enums import CertificationStatus, SkillStatus
from tests.conftest import API
from tests.test_approval_pending_count_and_rejection_reason import _pending_items
from tests.test_modulos_por_persona import AD, CL, CO, SA, _apagar, _escenario

pytestmark = pytest.mark.usefixtures("seed_data")
ACTIVE = f"{API}/alerts/active"


def _reviews(http, headers, client=None):
    params = {} if client is None else {"client_id": client}
    response = http.get(ACTIVE, headers=headers, params=params)
    assert response.status_code == 200
    return [a for a in response.json() if a["type"] in ("skill_reviewed", "certification_reviewed")]


@pytest.mark.parametrize("owner", [CO, AD])
def test_avisos_de_resolucion_solo_para_el_declarante(db, http_client, owner):
    e, other = _escenario(db), _escenario(db)
    skill, cert = _pending_items(db, e.u[owner], f"avisos {owner}")
    assert not _reviews(http_client, e.h[owner])
    for path, data in [
        (f"skills/user-skills/{skill.id}", {"status": "approved"}),
        (f"user-certifications/{cert.id}", {"status": "rejected", "rejection_reason": "Motivo privado"}),
    ]:
        result = http_client.post(f"{API}/{path}/verify", headers=e.h[SA], json=data)
        assert result.status_code == 200
    notices = _reviews(http_client, e.h[owner])
    assert len(notices) == 2
    assert {(a["entity_type"], a["entity_id"], a["type"]) for a in notices} == {
        ("user_skill", skill.id, "skill_reviewed"), ("user_certification", cert.id, "certification_reviewed")
    }
    assert all(a["severity"] == "info" and "privado" not in a["message"] for a in notices)
    assert any("Habilidad aprobada" in a["message"] for a in notices)
    assert any("Certificación rechazada" in a["message"] for a in notices)
    assert notices == _reviews(http_client, e.h[owner])
    for who in (e.h[SA], e.h[AD if owner == CO else CO], other.h[owner], other.h[SA]):
        assert not _reviews(http_client, who)
    assert not _reviews(http_client, e.h[owner], e.c)
    assert http_client.get(ACTIVE, headers=e.h[CL]).status_code == 403
    assert _apagar(http_client, e, owner, "training").status_code == 200
    assert not _reviews(http_client, e.h[owner])


def test_no_anticipa_ni_repite_resoluciones_caducadas_o_revocadas(db, http_client, monkeypatch):
    now = datetime(2026, 12, 14, 16)
    monkeypatch.setattr(import_module("app.modules.alerts.services.active_alerts_service"), "utcnow", lambda: now)
    e = _escenario(db)
    skill, cert = _pending_items(db, e.u[CO], "ventana")
    skill.status, cert.status = SkillStatus.REJECTED, CertificationStatus.APPROVED
    skill.verified_by = cert.verified_by = e.u[SA]
    skill.verified_at, cert.verified_at = now - timedelta(days=7), now + timedelta(seconds=1)
    db.commit()
    assert not _reviews(http_client, e.h[CO])
    skill.verified_at, cert.verified_at = now - timedelta(days=7) + timedelta(seconds=1), now
    db.commit()
    assert [a["entity_type"] for a in _reviews(http_client, e.h[CO])] == ["user_certification", "user_skill"]
    skill.verified_by, cert.status = None, CertificationStatus.PENDING
    db.commit()
    assert not _reviews(http_client, e.h[CO])
