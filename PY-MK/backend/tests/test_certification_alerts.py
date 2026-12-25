"""18-P-03. La campana y el canal en vivo usan el mismo cálculo."""
from datetime import datetime, timedelta

import pytest

from app.db.models.enums import CertificationStatus
from app.db.models.user import User
from app.db.models.user_certification import UserCertification
from tests.conftest import API
from tests.test_modulos_por_persona import AD, CL, CO, SA, _apagar, _escenario

pytestmark = pytest.mark.usefixtures("seed_data")
NOW = datetime(2026, 12, 14, 18)


def _cert(db, owner, name, days, status=CertificationStatus.APPROVED):
    item = UserCertification(
        user_id=owner, name=name, issuer="Academia", status=status,
        expires_at=None if days is None else NOW + timedelta(days=days),
    )
    db.add(item)
    db.flush()
    return item.id


def _active(http_client, headers, client=None):
    response = http_client.get(
        f"{API}/alerts/active", headers=headers, params={} if client is None else {"client_id": client}
    )
    assert response.status_code == 200, response.text
    items = [a for a in response.json() if a["type"] == "certification_expiring"]
    assert all(a["entity_type"] == "user_certification" and a["severity"] == "warning" for a in items)
    return [a["entity_id"] for a in items]


@pytest.fixture(autouse=True)
def _fixed_time(monkeypatch):
    from importlib import import_module
    monkeypatch.setattr(import_module("app.modules.alerts.services.active_alerts_service"), "utcnow", lambda: NOW)


def test_certificaciones_vigentes_no_renovadas_y_sin_duplicados(db, http_client):
    e = _escenario(db)
    uid = e.u[CO]
    soon = _cert(db, uid, "Hoy", 0.2)
    limit = _cert(db, uid, "Último día", 60.95)
    _cert(db, uid, "Renovada", 1)
    _cert(db, uid, "Renovada", 130)
    _cert(db, uid, "Permanente", None)
    _cert(db, uid, "Lejana", 61)
    _cert(db, uid, "Vencida", -0.1)
    _cert(db, uid, "Solicitada", 10, CertificationStatus.PENDING)
    _cert(db, uid, "Inválida", 10, CertificationStatus.REJECTED)
    _cert(db, uid, "Repetida", 4)
    last = _cert(db, uid, "Repetida", 4)
    db.commit()
    assert _active(http_client, e.h[SA]) == [soon, last, limit]
    _cert(db, uid, "Hoy", None)
    db.commit()
    assert _active(http_client, e.h[SA]) == [last, limit]


def test_avisos_aislados_por_persona_organizacion_modulo_y_cliente(db, http_client):
    e, other = _escenario(db), _escenario(db)
    personal = _cert(db, e.u[CO], "Personal", 5)
    team = _cert(db, e.u[AD], "Equipo", 8)
    _cert(db, other.u[CO], "Ajena", 3)
    _cert(db, e.u[CL], "Cliente", 3)
    db.commit()
    assert _active(http_client, e.h[CO]) == [personal]
    assert _active(http_client, e.h[AD]) == [personal, team]
    assert _active(http_client, e.h[SA], e.c) == []
    assert http_client.get(f"{API}/alerts/active", headers=e.h[CL]).status_code == 403
    assert _apagar(http_client, e, AD, "training").status_code == 200
    assert _active(http_client, e.h[AD]) == []
    db.get(User, e.u[CO]).is_active = False
    db.commit()
    assert _active(http_client, e.h[SA]) == [team]
