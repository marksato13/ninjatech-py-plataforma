"""D-40: la cotización en PDF, para el equipo y para el cliente.

Los importes salen del mismo cálculo del servidor que usa la pantalla. Un borrador
sale marcado como tal y el cliente no puede descargarlo. Un texto largo pasa de
página sin cortarse.
"""

from __future__ import annotations

import base64
import re
import zlib

import pytest
from sqlalchemy import func, select

from tests.work_orders_util import AuditLog, Caso

pytestmark = pytest.mark.usefixtures("seed_data")


def _texto(pdf: bytes) -> str:
    """El texto de todas las páginas, descomprimiendo cada flujo del PDF."""
    partes = []
    for crudo in re.findall(rb"stream\r?\n(.*?)\r?\n?endstream", pdf, re.S):
        # ReportLab codifica cada flujo en ASCII85 y lo comprime.
        try:
            partes.append(zlib.decompress(base64.a85decode(crudo.strip().removesuffix(b"~>"))))
        except (ValueError, zlib.error):
            partes.append(crudo)
    contenido = b"\n".join(partes).decode("latin-1")
    # Cada trozo de texto va entre paréntesis antes de Tj; se juntan en orden.
    trozos = re.findall(r"\(((?:\\.|[^\\)])*)\)\s*Tj", contenido)
    texto = " ".join(trozos)
    return re.sub(r"\\(\d{3})", lambda m: chr(int(m.group(1), 8)), texto).replace("\\(", "(").replace("\\)", ")")


def _paginas(pdf: bytes) -> int:
    return len(re.findall(rb"/Type /Page[^s]", pdf))


@pytest.fixture
def c(db, http_client):
    return Caso(db, http_client)


def _pdf(c, qid, quien):
    return c.h.get(f"/api/v1/quotes/{qid}/pdf", headers=quien)


def test_el_pdf_trae_los_importes_de_la_pantalla(c):
    _, qid = c.enviada()
    pantalla = c.get(f"/quotes/{qid}", c.admin).json()
    for quien in (c.admin, c.cli):
        r = _pdf(c, qid, quien)
        assert r.status_code == 200, r.text
        assert r.headers["content-type"] == "application/pdf"
        assert f'filename="{pantalla["number"]}-v{pantalla["version"]}.pdf"' in r.headers["content-disposition"]
        texto = _texto(r.content)
        assert "NinjaTech" in texto
        assert pantalla["number"] in texto and "Versión 1" in texto
        assert "Cliente A" in texto and "No enfría" in texto
        assert "Instalar" in texto and "Cable" in texto and "Mano de obra" in texto
        # 2 × 100,10 + 1,5 × 3,33 = 200,20 + 5,00 (redondeado) = 205,20; IGV 36,94; total 242,14.
        assert pantalla["subtotal"] == "205.20" and pantalla["tax"] == "36.94" and pantalla["total"] == "242.14"
        for monto in ("S/ 205.20", "S/ 36.94", "S/ 242.14", "S/ 200.20", "S/ 5.00"):
            assert monto in texto, monto
        assert "Vigente hasta" in texto
        assert "BORRADOR" not in texto


def test_un_borrador_sale_marcado_y_el_cliente_no_lo_descarga(c):
    _, qid = c.borrador()
    r = _pdf(c, qid, c.admin)
    assert r.status_code == 200
    assert "BORRADOR" in _texto(r.content)
    assert _pdf(c, qid, c.cli).status_code == 404


def test_solo_quien_puede_ver_la_cotizacion_la_descarga(db, c):
    _, qid = c.enviada()
    assert _pdf(c, qid, c.cli_otro).status_code == 404
    otra = Caso(db, c.h)
    assert _pdf(c, qid, otra.admin).status_code == 404
    assert _pdf(c, qid, otra.cli).status_code == 404
    assert _pdf(c, qid, c.tec).status_code == 403


def test_un_texto_largo_pasa_de_pagina_sin_cortarse(c):
    rid = c.solicitud()
    assert c.post(f"/work-requests/{rid}/status", c.admin, {"status": "reviewing"}).status_code == 200
    largo = lambda n: f"Partida {n:02d} " + "cableado estructurado categoría 6 " * 8 + f"FIN-{n:02d}"
    items = [{"kind": "material", "description": largo(n)[:300], "quantity": "1", "unit_price": "10.00"} for n in range(40)]
    assert all(i["description"].endswith(f"FIN-{n:02d}") for n, i in enumerate(items))
    r = c.post(f"/work-requests/{rid}/quotes", c.admin, c.cotizacion(items=items))
    assert r.status_code == 201, r.text
    pdf = _pdf(c, r.json()["id"], c.admin).content
    assert _paginas(pdf) >= 2
    texto = _texto(pdf)
    for n in range(40):
        assert f"FIN-{n:02d}" in texto, n
    assert "S/ 472.00" in texto  # 400,00 + IGV 72,00


def test_en_dolares_y_sin_igv(c):
    rid = c.solicitud()
    assert c.post(f"/work-requests/{rid}/status", c.admin, {"status": "reviewing"}).status_code == 200
    r = c.post(f"/work-requests/{rid}/quotes", c.admin, c.cotizacion(currency="USD", with_igv=False))
    texto = _texto(_pdf(c, r.json()["id"], c.admin).content)
    assert "US$ 205.20" in texto and "Sin IGV" in texto
    assert "S/" not in texto


def test_la_descarga_queda_en_la_auditoria(db, c):
    _, qid = c.enviada()
    _pdf(c, qid, c.cli)
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(AuditLog).where(
        AuditLog.organization_id == c.org, AuditLog.action == "quote.pdf_exported")) == 1
