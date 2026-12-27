"""D-25: el recorrido que hace la pantalla del editor de arquitectura, de punta a punta."""

from __future__ import annotations

import json

import pytest
from sqlalchemy import func, select

from app.db.models.architecture import ArchitectureElement, ArchitectureModel, ArchitectureRelationship
from app.db.models.audit_log import AuditLog
from tests.conftest import API
from tests.work_orders_util import Caso

pytestmark = pytest.mark.usefixtures("seed_data")
R = f"{API}/architecture"


@pytest.fixture
def c(db, http_client):
    return Caso(db, http_client)


def _ok(r, codigo=200):
    assert r.status_code == codigo, r.text
    return r.json() if r.content else None


def test_crear_editar_y_borrar_un_modelo_con_dos_elementos_y_su_relacion(db, http_client, c):
    h = c.admin
    modelo = _ok(http_client.post(f"{R}/models", json={"client_id": c.cliente.id, "name": "Mapa actual", "state": "baseline"},
                                  headers=h), 201)
    a = _ok(http_client.post(f"{R}/models/{modelo['id']}/elements", headers=h,
                             json={"layer": "business", "element_type": "Proceso de negocio", "name": "Ventas"}), 201)
    b = _ok(http_client.post(f"{R}/models/{modelo['id']}/elements", headers=h,
                             json={"layer": "application", "element_type": "Componente de aplicación", "name": "ERP"}), 201)
    rel = _ok(http_client.post(f"{R}/models/{modelo['id']}/relationships", headers=h,
                               json={"source_element_id": b["id"], "target_element_id": a["id"], "relationship_type": "serving"}), 201)

    _ok(http_client.put(f"{R}/elements/{a['id']}", json={"name": "Ventas y cobranza"}, headers=h))
    _ok(http_client.put(f"{R}/relationships/{rel['id']}", json={"relationship_type": "flow", "label": "pedidos"}, headers=h))
    _ok(http_client.put(f"{R}/models/{modelo['id']}", json={"name": "Mapa actual 2026", "state": "target"}, headers=h))
    visto = _ok(http_client.get(f"{R}/models/{modelo['id']}", headers=h))
    assert visto["name"] == "Mapa actual 2026" and visto["state"] == "target"
    assert {e["name"] for e in visto["elements"]} == {"Ventas y cobranza", "ERP"}
    assert [(r["relationship_type"], r["label"]) for r in visto["relationships"]] == [("flow", "pedidos")]

    # Borrar un elemento se lleva sus relaciones, y la auditoría dice cuántas.
    _ok(http_client.delete(f"{R}/elements/{a['id']}", headers=h), 204)
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(ArchitectureRelationship)
                     .where(ArchitectureRelationship.model_id == modelo["id"])) == 0
    meta = db.scalar(select(AuditLog.metadata_json).where(AuditLog.organization_id == c.org,
                                                          AuditLog.action == "architecture_element.deleted"))
    assert json.loads(meta) == {"relationships_removed": 1}

    _ok(http_client.delete(f"{R}/models/{modelo['id']}", headers=h), 204)
    db.expire_all()
    assert db.get(ArchitectureModel, modelo["id"]) is None
    assert db.scalar(select(func.count()).select_from(ArchitectureElement)
                     .where(ArchitectureElement.model_id == modelo["id"])) == 0


def test_el_colaborador_solo_consulta_y_otra_organizacion_no_ve_nada(db, http_client, c):
    modelo = _ok(http_client.post(f"{R}/models", json={"client_id": c.cliente.id, "name": "Mapa", "state": "baseline"},
                                  headers=c.admin), 201)
    el = _ok(http_client.post(f"{R}/models/{modelo['id']}/elements", headers=c.admin,
                              json={"layer": "technology", "element_type": "Nodo", "name": "Servidor"}), 201)
    for metodo, url, cuerpo in (
        ("post", f"{R}/models/{modelo['id']}/elements", {"layer": "business", "element_type": "Actor", "name": "X"}),
        ("put", f"{R}/elements/{el['id']}", {"name": "Otro"}), ("delete", f"{R}/elements/{el['id']}", None),
        ("put", f"{R}/models/{modelo['id']}", {"name": "Otro"}), ("delete", f"{R}/models/{modelo['id']}", None),
    ):
        kw = {"json": cuerpo} if cuerpo else {}
        assert getattr(http_client, metodo)(url, headers=c.tec, **kw).status_code == 403
    otra = Caso(db, http_client)
    assert http_client.get(f"{R}/models/{modelo['id']}", headers=otra.admin).status_code == 404
    assert http_client.delete(f"{R}/elements/{el['id']}", headers=otra.admin).status_code == 404
    db.expire_all()
    assert db.get(ArchitectureElement, el["id"]).name == "Servidor"
