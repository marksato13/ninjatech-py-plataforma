"""D-44: el cliente valora una orden después de dar la conformidad.

Una valoración por orden, solo del cliente de esa orden, y nunca bloquea la
conformidad. Gestión ve el promedio y los comentarios; sin valoraciones no hay promedio.
"""

from __future__ import annotations

import pytest
from sqlalchemy import func, select

from tests.work_orders_util import AuditLog, Caso, WorkOrder

pytestmark = pytest.mark.usefixtures("seed_data")


@pytest.fixture
def c(db, http_client):
    return Caso(db, http_client)


def _terminada(c):
    oid = c.asignada()
    assert c.mover(oid, c.tec, "in_progress").status_code == 200
    r = c.mover(oid, c.tec, "completed", note="Equipo cambiado y probado")
    assert r.status_code == 200, r.text
    return oid


def _aceptada(c):
    oid = _terminada(c)
    r = c.mover(oid, c.cli, "accepted")
    assert r.status_code == 200, r.text
    return oid


def _valorar(c, oid, quien=None, **cuerpo):
    return c.post(f"/work-orders/{oid}/rating", quien or c.cli, {"score": 5, **cuerpo})


def test_la_conformidad_no_pide_valoracion(db, c):
    oid = _aceptada(c)
    db.expire_all()
    assert db.get(WorkOrder, oid).status == "accepted"
    assert c.get(f"/work-orders/{oid}", c.cli).json()["rating"] is None


def test_el_cliente_valora_una_vez_y_la_ve_en_su_orden(db, c):
    oid = _aceptada(c)
    r = _valorar(c, oid, score=4, comment="  Puntuales y ordenados  ")
    assert r.status_code == 201, r.text
    assert r.json()["score"] == 4 and r.json()["comment"] == "Puntuales y ordenados"
    assert c.get(f"/work-orders/{oid}", c.cli).json()["rating"]["score"] == 4
    assert _valorar(c, oid, score=1).status_code == 409
    assert c.get(f"/work-orders/{oid}", c.cli).json()["rating"]["score"] == 4
    assert db.scalar(select(func.count()).select_from(AuditLog).where(
        AuditLog.organization_id == c.org, AuditLog.action == "work_order.rated")) == 1


def test_el_comentario_es_opcional(c):
    oid = _aceptada(c)
    r = _valorar(c, oid, score=3)
    assert r.status_code == 201 and r.json()["comment"] is None


@pytest.mark.parametrize("cuerpo", [{"score": 0}, {"score": 6}, {"score": 5, "comment": "x" * 501}])
def test_nota_fuera_de_rango_o_comentario_largo_se_rechaza(c, cuerpo):
    oid = _aceptada(c)
    assert c.post(f"/work-orders/{oid}/rating", c.cli, cuerpo).status_code == 422


def test_antes_de_la_conformidad_no_se_valora(c):
    oid = _terminada(c)
    r = _valorar(c, oid)
    assert r.status_code == 409 and "conformidad" in r.json()["detail"]


def test_solo_el_cliente_de_esa_orden_valora(db, c):
    oid = _aceptada(c)
    assert _valorar(c, oid, c.cli_otro).status_code == 404
    otra = Caso(db, c.h)
    assert _valorar(c, oid, otra.cli).status_code == 404
    for quien in (c.admin, c.tec):
        assert _valorar(c, oid, quien).status_code == 403
    assert c.get(f"/work-orders/{oid}", c.cli).json()["rating"] is None


def test_gestion_ve_promedio_y_comentarios_y_sin_valoraciones_no_hay_promedio(db, c):
    vacio = c.get("/work-orders/ratings/summary", c.admin)
    assert vacio.status_code == 200, vacio.text
    assert vacio.json() == {"count": 0, "average": None, "recent": []}
    a, b = _aceptada(c), _aceptada(c)
    _valorar(c, a, score=5, comment="Excelente")
    _valorar(c, b, score=2)
    r = c.get("/work-orders/ratings/summary", c.admin).json()
    assert r["count"] == 2 and r["average"] == 3.5
    assert [x["score"] for x in r["recent"]] == [2, 5]
    assert r["recent"][1]["comment"] == "Excelente" and r["recent"][1]["client_name"] == "Cliente A"
    # Otra organización no cuenta ni ve estas valoraciones.
    otra = Caso(db, c.h)
    assert c.get("/work-orders/ratings/summary", otra.admin).json()["count"] == 0
    for quien in (c.cli, c.tec):
        assert c.get("/work-orders/ratings/summary", quien).status_code == 403


def test_el_equipo_ve_la_valoracion_en_la_orden(c):
    oid = _aceptada(c)
    _valorar(c, oid, score=5, comment="Bien")
    assert c.get(f"/work-orders/{oid}", c.admin).json()["rating"]["comment"] == "Bien"
