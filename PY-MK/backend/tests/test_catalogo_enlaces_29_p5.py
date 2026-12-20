"""29-P5: verificación de los enlaces oficiales del catálogo.

Nunca se sale a internet: el DNS y el HTTP se simulan con un resolver falso y
`httpx.MockTransport`.
"""

from uuid import uuid4

import httpx
import pytest

from app.db.models.catalog_device import CatalogDevice
from app.db.models.catalog_device_link import CatalogDeviceLink
from app.modules.device_catalog import link_check
from tests.conftest import API

PUBLICA = "93.184.216.34"


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


def _resolver(mapa: dict[str, str]):
    def resolver(host: str):
        if host not in mapa:
            raise OSError("sin DNS")
        return [mapa[host]]
    return resolver


def _cliente(respuestas: dict[str, httpx.Response | Exception]):
    def manejar(request: httpx.Request) -> httpx.Response:
        r = respuestas[str(request.url)]
        if isinstance(r, Exception):
            raise r
        return r
    return httpx.Client(transport=httpx.MockTransport(manejar), follow_redirects=False)


# --- comprobar() --------------------------------------------------------------


def test_respuesta_200_es_ok():
    c = _cliente({"https://cisco.example/ds.pdf": httpx.Response(200)})
    assert link_check.comprobar("https://cisco.example/ds.pdf", c, _resolver({"cisco.example": PUBLICA})) == "ok"


@pytest.mark.parametrize("codigo", [404, 410, 500, 503])
def test_errores_del_servidor_son_caido(codigo):
    c = _cliente({"https://cisco.example/x": httpx.Response(codigo)})
    assert link_check.comprobar("https://cisco.example/x", c, _resolver({"cisco.example": PUBLICA})) == "caido"


@pytest.mark.parametrize("codigo", [401, 403, 429])
def test_bloqueo_a_robots_es_dudoso(codigo):
    c = _cliente({"https://huawei.example/x": httpx.Response(codigo)})
    assert link_check.comprobar("https://huawei.example/x", c, _resolver({"huawei.example": PUBLICA})) == "dudoso"


def test_sin_conexion_es_caido():
    c = _cliente({"https://cisco.example/x": httpx.ConnectError("caído")})
    assert link_check.comprobar("https://cisco.example/x", c, _resolver({"cisco.example": PUBLICA})) == "caido"


def test_head_no_permitido_reintenta_con_get():
    def manejar(request):
        return httpx.Response(405 if request.method == "HEAD" else 200)
    c = httpx.Client(transport=httpx.MockTransport(manejar))
    assert link_check.comprobar("https://mikrotik.example/a", c, _resolver({"mikrotik.example": PUBLICA})) == "ok"


def test_sigue_redirecciones_publicas():
    c = _cliente({
        "https://cisco.example/viejo": httpx.Response(301, headers={"location": "/nuevo"}),
        "https://cisco.example/nuevo": httpx.Response(200),
    })
    assert link_check.comprobar("https://cisco.example/viejo", c, _resolver({"cisco.example": PUBLICA})) == "ok"


@pytest.mark.parametrize("ip", ["127.0.0.1", "10.0.0.5", "192.168.1.1", "169.254.169.254", "::1"])
def test_nunca_visita_direcciones_privadas(ip):
    visitas = []
    c = httpx.Client(transport=httpx.MockTransport(lambda r: visitas.append(r) or httpx.Response(200)))
    assert link_check.comprobar("https://interno.example/", c, _resolver({"interno.example": ip})) == "caido"
    assert visitas == []


def test_una_redireccion_hacia_la_red_interna_no_se_sigue():
    visitas = []

    def manejar(request):
        visitas.append(str(request.url))
        return httpx.Response(302, headers={"location": "http://metadata.example/latest"})

    c = httpx.Client(transport=httpx.MockTransport(manejar))
    resolver = _resolver({"cisco.example": PUBLICA, "metadata.example": "169.254.169.254"})
    assert link_check.comprobar("https://cisco.example/x", c, resolver) == "caido"
    assert visitas == ["https://cisco.example/x"]


@pytest.mark.parametrize("url", ["ftp://cisco.example/x", "file:///etc/passwd", "javascript:alert(1)"])
def test_solo_http_y_https(url):
    assert link_check.destino_publico(url, _resolver({"cisco.example": PUBLICA})) is False


# --- aplicar() ----------------------------------------------------------------


def test_caido_marca_sin_borrar_y_sugiere_el_archivo_web():
    link = CatalogDeviceLink(url="https://cisco.example/ds.pdf", link_type="datasheet")
    link_check.aplicar(link, "caido")
    assert link.broken_since is not None and link.last_checked_at is not None
    assert link.archive_url == "https://web.archive.org/web/https://cisco.example/ds.pdf"
    desde = link.broken_since
    link_check.aplicar(link, "caido")
    assert link.broken_since == desde, "La segunda caída no debe mover la fecha original"


def test_no_pisa_un_respaldo_puesto_a_mano():
    link = CatalogDeviceLink(url="https://cisco.example/ds.pdf", link_type="datasheet", archive_url="https://espejo.example/ds")
    link_check.aplicar(link, "caido")
    assert link.archive_url == "https://espejo.example/ds"


def test_vuelve_a_responder_y_se_quita_la_marca():
    link = CatalogDeviceLink(url="https://cisco.example/ds.pdf", link_type="datasheet")
    link_check.aplicar(link, "caido")
    link_check.aplicar(link, "ok")
    assert link.broken_since is None


def test_dudoso_no_cambia_la_marca():
    link = CatalogDeviceLink(url="https://cisco.example/ds.pdf", link_type="datasheet")
    link_check.aplicar(link, "caido")
    desde = link.broken_since
    link_check.aplicar(link, "dudoso")
    assert link.broken_since == desde


# --- API ----------------------------------------------------------------------


@pytest.fixture
def modelo(db):
    s = uuid4().hex[:6]
    device = CatalogDevice(slug=f"t29p5-{s}", brand="Cisco", model=f"C9200-{s}", category="switch")
    db.add(device)
    db.commit()
    return device


def test_alta_rechaza_esquemas_que_no_son_web(http_client, admin_token, modelo):
    r = http_client.post(
        f"{API}/catalog/devices/{modelo.id}/links",
        json={"link_type": "datasheet", "url": "javascript:alert(1)"},
        headers=_auth(admin_token),
    )
    assert r.status_code == 422


def test_comprobar_ahora_marca_el_enlace_caido(http_client, admin_token, modelo, monkeypatch):
    alta = http_client.post(
        f"{API}/catalog/devices/{modelo.id}/links",
        json={"link_type": "datasheet", "url": "https://cisco.example/ds.pdf"},
        headers=_auth(admin_token),
    ).json()
    monkeypatch.setattr(link_check, "_resolver", _resolver({"cisco.example": PUBLICA}))
    monkeypatch.setattr(link_check, "nuevo_cliente", lambda: _cliente({"https://cisco.example/ds.pdf": httpx.Response(404)}))

    r = http_client.post(f"{API}/catalog/devices/{modelo.id}/links/{alta['id']}/check", headers=_auth(admin_token))
    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["broken_since"] and cuerpo["last_checked_at"]
    assert cuerpo["archive_url"].startswith("https://web.archive.org/web/")

    ficha = http_client.get(f"{API}/catalog/devices/{modelo.id}", headers=_auth(admin_token)).json()
    assert [l["id"] for l in ficha["links"]] == [alta["id"]], "El enlace caído no se elimina"


def test_colaborador_no_puede_lanzar_la_comprobacion(http_client, collaborator_token, modelo, db):
    link = CatalogDeviceLink(catalog_device_id=modelo.id, link_type="datasheet", url="https://cisco.example/a")
    db.add(link)
    db.commit()
    r = http_client.post(f"{API}/catalog/devices/{modelo.id}/links/{link.id}/check", headers=_auth(collaborator_token))
    assert r.status_code == 403


def test_enlace_de_otro_modelo_da_404(http_client, admin_token, modelo):
    r = http_client.post(f"{API}/catalog/devices/{modelo.id}/links/999999/check", headers=_auth(admin_token))
    assert r.status_code == 404


def test_barrido_recorre_todos(db, modelo, monkeypatch):
    db.add_all([
        CatalogDeviceLink(catalog_device_id=modelo.id, link_type="datasheet", url="https://cisco.example/bien"),
        CatalogDeviceLink(catalog_device_id=modelo.id, link_type="firmware", url="https://cisco.example/mal"),
    ])
    db.commit()
    from tests.conftest import TestingSession

    def manejar(request):
        return httpx.Response(200 if request.url.path == "/bien" else 404)

    resumen = link_check.verificar_todos(
        session_factory=TestingSession,
        client_factory=lambda: httpx.Client(transport=httpx.MockTransport(manejar)),
        resolver=_resolver({"cisco.example": PUBLICA}),
    )
    assert resumen.ok >= 1 and resumen.caido >= 1
