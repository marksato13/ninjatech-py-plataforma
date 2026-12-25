"""La sesión del navegador va en una cookie httpOnly y no sirve desde otra web (ADR-011)."""

import pytest
from starlette.websockets import WebSocketDisconnect

from app.common import sesion_cookie
from app.core.config import settings
from app.modules.alerts.routers import router as alertas
from tests.conftest import API, TestingSession

CORREO, CLAVE = "test-admin@ninjasec.local", "testpassword123"
WEB = {sesion_cookie.CABECERA: "1"}


def _entra(c):
    r = c.post(f"{API}/auth/login", json={"email": CORREO, "password": CLAVE})
    assert r.status_code == 200, r.text
    return r


@pytest.fixture
def navegador(http_client, seed_data):
    http_client.cookies.clear()
    yield http_client
    http_client.cookies.clear()


def test_la_cookie_no_se_lee_desde_javascript_ni_viaja_a_otra_web(navegador):
    cookie = _entra(navegador).headers["set-cookie"]
    assert cookie.startswith("nt_sesion=")
    for atributo in ("HttpOnly", "SameSite=strict", "Path=/", f"Max-Age={settings.access_token_expire_minutes * 60}"):
        assert atributo in cookie
    assert "Domain" not in cookie


def test_en_produccion_exige_https(navegador, monkeypatch):
    monkeypatch.setattr(settings, "is_production", True)
    cookie = _entra(navegador).headers["set-cookie"]
    assert cookie.startswith("__Host-nt_sesion=")
    assert "Secure" in cookie


def test_la_cookie_vale_solo_con_la_cabecera_de_la_web(navegador):
    _entra(navegador)
    assert navegador.get(f"{API}/auth/me", headers=WEB).json()["email"] == CORREO
    # Lo que lograría otra web: la cookie sin la cabecera, en lectura y en escritura.
    for cabeceras in ({}, {sesion_cookie.CABECERA: "0"}, {"Authorization": "Basic x"}):
        assert navegador.get(f"{API}/auth/me", headers=cabeceras).status_code == 401
        assert navegador.patch(f"{API}/auth/profile", json={"job_title": "x"}, headers=cabeceras).status_code == 401
    # La puerta del staging público añade `Authorization: Basic`: con la cabecera, la sesión sigue valiendo.
    assert navegador.get(f"{API}/auth/me", headers={**WEB, "Authorization": "Basic x"}).status_code == 200


def test_otra_web_no_puede_poner_la_cabecera(navegador):
    r = navegador.options(f"{API}/auth/me", headers={
        "Origin": "https://otra.example", "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": sesion_cookie.CABECERA,
    })
    assert r.status_code == 400
    assert "access-control-allow-origin" not in r.headers


@pytest.mark.parametrize("tipo", ["text/plain", "application/x-www-form-urlencoded"])
def test_un_formulario_de_otra_web_no_puede_iniciar_sesion(navegador, tipo):
    r = navegador.post(f"{API}/auth/login", content=f'{{"email": "{CORREO}", "password": "{CLAVE}"}}',
                       headers={"Content-Type": tipo, "Origin": "https://otra.example"})
    assert r.status_code == 422
    assert "set-cookie" not in r.headers


def test_un_bearer_malo_no_se_salva_con_la_cookie(navegador):
    _entra(navegador)
    assert navegador.get(f"{API}/auth/me", headers={**WEB, "Authorization": "Bearer inventado"}).status_code == 401


def test_salir_anula_y_borra_la_cookie(navegador):
    _entra(navegador)
    guardada = navegador.cookies["nt_sesion"]
    # Otra web no puede cerrar la sesión de nadie.
    assert "set-cookie" not in navegador.post(f"{API}/auth/logout").headers
    assert navegador.get(f"{API}/auth/me", headers=WEB).status_code == 200
    r = navegador.post(f"{API}/auth/logout", headers=WEB)
    assert r.status_code == 200 and "Max-Age=0" in r.headers["set-cookie"]
    assert "nt_sesion" not in navegador.cookies
    navegador.cookies.set("nt_sesion", guardada)
    assert navegador.get(f"{API}/auth/me", headers=WEB).status_code == 401


def test_cerrar_otra_sesion_con_bearer_respeta_la_cookie(navegador):
    otra = _entra(navegador).json()["access_token"]
    _entra(navegador)
    r = navegador.post(f"{API}/auth/logout", headers={**WEB, "Authorization": f"Bearer {otra}"})
    assert "set-cookie" not in r.headers
    assert navegador.get(f"{API}/auth/me", headers=WEB).status_code == 200


def test_cambiar_la_clave_renueva_la_cookie(navegador):
    _entra(navegador)
    vieja = navegador.cookies["nt_sesion"]
    r = navegador.post(f"{API}/auth/change-password", headers=WEB,
                       json={"current_password": CLAVE, "new_password": "otra-clave-larga-1"})
    assert r.status_code == 200, r.text
    try:
        assert navegador.cookies["nt_sesion"] != vieja
        assert navegador.get(f"{API}/auth/me", headers=WEB).status_code == 200
        assert navegador.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {vieja}"}).status_code == 401
    finally:
        r = navegador.post(f"{API}/auth/change-password", headers=WEB,
                           json={"current_password": "otra-clave-larga-1", "new_password": CLAVE})
        assert r.status_code == 200, r.text


@pytest.mark.parametrize(("origen", "entra"), [
    ("http://testserver", True), (settings.cors_origin_list[0], True),
    ("https://otra.example", False), ("http://testserver.otra.example", False), ("null", False), (None, False),
])
def test_el_websocket_acepta_la_cookie_solo_desde_la_web(navegador, monkeypatch, origen, entra):
    monkeypatch.setattr(alertas, "SessionLocal", TestingSession)
    _entra(navegador)
    cookie = f"nt_sesion={navegador.cookies['nt_sesion']}"
    cabeceras = {"cookie": cookie, **({"origin": origen} if origen else {})}
    with navegador.websocket_connect(f"{API}/alerts/ws", headers=cabeceras) as ws:
        ws.send_json({"type": "auth"})
        if entra:
            assert ws.receive_json()["type"] == "alerts"
        else:
            with pytest.raises(WebSocketDisconnect) as cierre:
                ws.receive_json()
            assert cierre.value.code == 4401