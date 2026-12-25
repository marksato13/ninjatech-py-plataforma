"""Cerrar sesión anula el acceso en el servidor, solo el de ese dispositivo (ADR-011)."""

from datetime import timedelta

from sqlalchemy import func, select

from app.core.security import create_access_token
from app.core.time_utils import utcnow
from app.db.models.revoked_session import RevokedSession
from app.modules.alerts.routers import router as alertas
from tests.conftest import API, TestingSession

CORREO, CLAVE = "test-admin@ninjasec.local", "testpassword123"


def _entra(c):
    r = c.post(f"{API}/auth/login", json={"email": CORREO, "password": CLAVE})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _yo(c, h):
    return c.get(f"{API}/auth/me", headers=h).status_code


def test_el_token_deja_de_valer_y_la_otra_sesion_sigue(http_client, seed_data, monkeypatch):
    monkeypatch.setattr(alertas, "SessionLocal", TestingSession)
    # Entradas seguidas, en el mismo segundo: aun así son sesiones distintas.
    portatil, movil = _entra(http_client), _entra(http_client)
    assert portatil != movil
    r = http_client.post(f"{API}/auth/logout", headers=portatil)
    assert (r.status_code, r.json()) == (200, {"message": "Sesión cerrada"})
    assert _yo(http_client, portatil) == 401
    assert _yo(http_client, movil) == 200
    # El WebSocket de alertas usa la misma regla.
    assert alertas._resolve_ws_user(portatil["Authorization"][7:]) is None
    assert alertas._resolve_ws_user(movil["Authorization"][7:]) is not None
    # Repetirlo no falla, y volver a entrar funciona.
    assert http_client.post(f"{API}/auth/logout", headers=portatil).status_code == 200
    assert _yo(http_client, _entra(http_client)) == 200


def test_sin_token_o_con_uno_ajeno_responde_igual_y_no_guarda_nada(http_client, db, seed_data):
    antes = db.scalar(select(func.count()).select_from(RevokedSession))
    caducado = create_access_token(CORREO, timedelta(seconds=-5))
    for h in ({}, {"Authorization": "Bearer inventado"}, {"Authorization": "Basic x"},
              {"Authorization": f"Bearer {caducado}"}):
        r = http_client.post(f"{API}/auth/logout", headers=h)
        assert (r.status_code, r.json()) == (200, {"message": "Sesión cerrada"})
    assert db.scalar(select(func.count()).select_from(RevokedSession)) == antes


def test_guarda_el_resumen_y_limpia_lo_caducado(http_client, db, seed_data):
    db.add(RevokedSession(digest="0" * 64, expires_at=utcnow() - timedelta(minutes=1)))
    db.commit()
    h = _entra(http_client)
    http_client.post(f"{API}/auth/logout", headers=h)
    filas = {f.digest for f in db.scalars(select(RevokedSession))}
    assert "0" * 64 not in filas
    assert all(len(x) == 64 and x not in h["Authorization"] for x in filas)
