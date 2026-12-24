"""Pruebas de los limpiadores de la ficha de sistemas (35-P-01)."""

import pytest

from app.modules.client_systems.schemas import texto_o_nada, url_limpia


def test_url_limpia_devuelve_none_si_viene_vacia():
    assert url_limpia(None) is None
    assert url_limpia("") is None
    assert url_limpia("   ") is None


def test_url_limpia_quita_los_espacios_de_los_extremos():
    assert url_limpia("  https://github.com/empresa/repo  ") == "https://github.com/empresa/repo"


def test_url_limpia_acepta_http_con_puerto():
    assert url_limpia("http://intranet.local:8080/app") == "http://intranet.local:8080/app"


@pytest.mark.parametrize(
    "url",
    [
        "github.com/empresa/repo",
        "ftp://servidor/x",
        "https://",
        "javascript:alert(1)",
    ],
)
def test_url_limpia_rechaza_url_invalida(url):
    with pytest.raises(ValueError):
        url_limpia(url)


@pytest.mark.parametrize(
    "url",
    [
        "https://ana:x@github.com/repo",
        "https://ana@github.com/repo",
    ],
)
def test_url_limpia_rechaza_usuario_o_clave_incrustados(url):
    with pytest.raises(ValueError):
        url_limpia(url)


def test_texto_devuelve_none_si_viene_vacio():
    assert texto_o_nada(None) is None
    assert texto_o_nada("") is None
    assert texto_o_nada("   ") is None


def test_texto_quita_los_espacios_de_los_extremos():
    assert texto_o_nada("  Django 5  ") == "Django 5"
