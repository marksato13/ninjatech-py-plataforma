"""20-P-12: un cambio en un servicio llega a la web solo con aprobación, y se puede volver atrás."""

from __future__ import annotations

import json
from uuid import uuid4

import pytest

from app.db.models.audit_log import AuditLog
from app.db.models.business_line import BusinessLine, UserLine
from app.db.models.enums import RoleCode
from app.db.models.service import Service
from app.db.models.service_revision import ServiceRevision
from tests.conftest import API
from tests.test_modulos_por_persona import _apagar, _escenario

pytestmark = pytest.mark.usefixtures("seed_data")
SA, AD, CO, CL = RoleCode.SUPER_ADMIN, RoleCode.ADMIN, RoleCode.COLLABORATOR, RoleCode.CLIENT
NUEVO = {"title": "Servicio renovado", "category": "Red", "summary": "Resumen nuevo", "description": "Detalle nuevo",
         "price_label": "S/ 120", "is_public": True, "active": True}


@pytest.fixture
def e(db):
    return _escenario(db)


def _guardar(c, e, rol=AD, version=0, **cambios):
    return c.put(f"{API}/services/{e.s}/draft", headers=e.h[rol], json={**NUEVO, "edit_version": version, **cambios})


def _accion(c, e, accion, version, rol=AD, **extra):
    return c.post(f"{API}/services/{e.s}/draft/{accion}", headers=e.h[rol], json={"edit_version": version, **extra})


def _en_la_web(c, service_id):
    return next((x for x in c.get(f"{API}/services/").json() if x["id"] == service_id), None)


def _publicar(c, e, version=0, **cambios):
    v = _guardar(c, e, version=version, **cambios).json()["draft"]["edit_version"]
    v = _accion(c, e, "submit", v).json()["draft"]["edit_version"]
    r = _accion(c, e, "publish", v, SA)
    assert r.status_code == 200, r.text
    return r.json()


def test_de_borrador_a_la_web_con_aprobacion_auditada(db, http_client, e):
    antes = _en_la_web(http_client, e.s)
    r = _guardar(http_client, e)
    assert r.status_code == 200, r.text
    assert r.json()["draft"]["status"] == "draft"
    assert r.json()["draft"]["edited_by_name"] == "N admin"
    assert _accion(http_client, e, "publish", 1, SA).status_code == 409  # sin enviar no se publica
    assert _accion(http_client, e, "submit", 1).json()["draft"]["status"] == "submitted"
    # Ni la web, ni el portal, ni el catálogo del panel cambian con un borrador.
    assert _en_la_web(http_client, e.s) == antes
    for rol in (AD, CL):
        assert next(x for x in http_client.get(f"{API}/services/", headers=e.h[rol]).json() if x["id"] == e.s) == antes

    assert _accion(http_client, e, "publish", 2, AD).status_code == 403
    r = _accion(http_client, e, "publish", 2, SA)
    assert r.status_code == 200, r.text
    ahora = _en_la_web(http_client, e.s)
    assert {k: ahora[k] for k in NUEVO} == NUEVO
    assert ahora["slug"] == antes["slug"]
    assert r.json()["draft"] is None
    assert [(x["revision"], x["status"], x["title"]) for x in r.json()["history"]] == [
        (2, "published", "Servicio renovado"), (1, "superseded", "Servicio")]
    fila = db.query(AuditLog).filter_by(action="service.published", entity_id=str(e.s), organization_id=e.org).one()
    assert fila.user_id == e.u[SA]
    assert json.loads(fila.metadata_json) == {"revision": 2}


def test_recuperar_la_version_anterior_pasa_por_la_misma_aprobacion(http_client, e):
    anterior = next(x for x in _publicar(http_client, e)["history"] if x["status"] == "superseded")
    url = f"{API}/services/{e.s}/revisions"
    r = http_client.post(f"{url}/{anterior['id']}/restore", headers=e.h[AD])
    assert r.status_code == 200, r.text
    assert r.json()["draft"]["title"] == "Servicio"
    assert _en_la_web(http_client, e.s)["title"] == "Servicio renovado"
    assert http_client.post(f"{url}/{anterior['id']}/restore", headers=e.h[AD]).status_code == 409  # ya hay borrador
    v = _accion(http_client, e, "submit", 1).json()["draft"]["edit_version"]
    historial = _accion(http_client, e, "publish", v, SA).json()["history"]
    assert _en_la_web(http_client, e.s)["title"] == "Servicio"
    assert [x["status"] for x in historial] == ["published", "superseded", "superseded"]
    assert http_client.post(f"{url}/{historial[0]['id']}/restore", headers=e.h[AD]).status_code == 404  # la vigente


def test_editar_lo_enviado_lo_devuelve_a_borrador_y_una_copia_vieja_es_409(http_client, e):
    _guardar(http_client, e)
    assert _guardar(http_client, e).status_code == 409  # otra persona abrió sin ver el borrador
    _accion(http_client, e, "submit", 1)
    r = _guardar(http_client, e, version=2, title="Cambiado después")
    assert (r.json()["draft"]["status"], r.json()["draft"]["edit_version"]) == ("draft", 3)
    assert _accion(http_client, e, "publish", 2, SA).status_code == 409
    assert _en_la_web(http_client, e.s)["title"] == "Servicio"


def test_devolver_guarda_el_motivo_y_descartar_quita_el_borrador(db, http_client, e):
    _guardar(http_client, e)
    _accion(http_client, e, "submit", 1)
    assert _accion(http_client, e, "return", 2, AD, note="No procede").status_code == 403
    assert _accion(http_client, e, "return", 2, SA, note="  ").status_code == 422
    r = _accion(http_client, e, "return", 2, SA, note="Falta el precio").json()["draft"]
    assert (r["status"], r["review_note"]) == ("draft", "Falta el precio")
    # Enviarlo de nuevo limpia el motivo: ya se atendió.
    assert _accion(http_client, e, "submit", 3).json()["draft"]["review_note"] is None
    url = f"{API}/services/{e.s}/draft"
    assert http_client.delete(url, params={"edit_version": 1}, headers=e.h[AD]).status_code == 409
    assert http_client.delete(url, params={"edit_version": 4}, headers=e.h[AD]).json()["draft"] is None
    assert db.query(ServiceRevision).filter_by(service_id=e.s).count() == 0


def test_un_borrador_igual_a_lo_publicado_no_se_envia(http_client, e):
    igual = {"title": "Servicio", "category": None, "summary": "res", "description": " des ", "price_label": "S/ 99"}
    assert _guardar(http_client, e, **igual).status_code == 200
    assert _accion(http_client, e, "submit", 1).status_code == 409


def test_publicar_puede_retirar_el_servicio_de_la_web(http_client, e):
    _publicar(http_client, e, active=False)
    assert _en_la_web(http_client, e.s) is None


def test_otra_organizacion_recibe_404_en_todas_las_rutas(db, http_client, e):
    otra = _escenario(db)
    version = _publicar(http_client, e)["history"][1]["id"]
    _guardar(http_client, e, title="Secreto")
    base = f"{API}/services/{e.s}"
    h = otra.h[SA]
    assert http_client.get(f"{base}/revisions", headers=h).status_code == 404
    assert http_client.put(f"{base}/draft", headers=h, json={**NUEVO, "edit_version": 1}).status_code == 404
    for accion, extra in (("submit", {}), ("publish", {}), ("return", {"note": "motivo"})):
        assert http_client.post(f"{base}/draft/{accion}", headers=h, json={"edit_version": 1, **extra}).status_code == 404
    assert http_client.delete(f"{base}/draft", params={"edit_version": 1}, headers=h).status_code == 404
    assert http_client.post(f"{base}/revisions/{version}/restore", headers=h).status_code == 404
    # Una versión ajena tampoco entra por un servicio propio.
    assert http_client.post(f"{API}/services/{otra.s}/revisions/{version}/restore", headers=h).status_code == 404
    assert http_client.get(f"{API}/services/revisions/open", headers=h).json() == []
    assert http_client.get(f"{API}/services/revisions/open", headers=e.h[AD]).json() == [
        {"service_id": e.s, "status": "draft"}]


def test_sin_sesion_cliente_y_colaborador_no_entran(http_client, e):
    _guardar(http_client, e)
    for ruta in (f"{e.s}/revisions", "revisions/open"):
        assert http_client.get(f"{API}/services/{ruta}").status_code == 401
        for rol in (CO, CL):
            assert http_client.get(f"{API}/services/{ruta}", headers=e.h[rol]).status_code == 403
    for rol in (CO, CL):
        assert _guardar(http_client, e, rol, 1).status_code == 403
    _apagar(http_client, e, AD, "services")
    assert _guardar(http_client, e, AD, 1).status_code == 403


def test_un_admin_no_edita_servicios_de_otra_linea(db, http_client, e):
    x = uuid4().hex[:8]
    suya = BusinessLine(organization_id=e.org, code=f"a{x}", name=f"A {x}")
    ajena = BusinessLine(organization_id=e.org, code=f"b{x}", name=f"B {x}")
    db.add_all([suya, ajena])
    db.flush()
    db.add(UserLine(user_id=e.u[AD], line_id=suya.id))
    db.get(Service, e.s).line_id = ajena.id
    db.commit()
    assert _guardar(http_client, e).status_code == 404
    assert _guardar(http_client, e, SA).status_code == 200
    assert http_client.get(f"{API}/services/revisions/open", headers=e.h[AD]).json() == []
    db.get(Service, e.s).line_id = suya.id
    db.commit()
    assert _guardar(http_client, e, version=1).status_code == 200
    assert len(http_client.get(f"{API}/services/revisions/open", headers=e.h[AD]).json()) == 1


def test_lo_que_crea_un_admin_como_publico_espera_aprobacion(http_client, e):
    def crear(rol, **extra):
        return http_client.post(f"{API}/services/", headers=e.h[rol],
                                json={"title": "Recién creado", "slug": uuid4().hex, **extra}).json()

    nuevo = crear(AD)
    assert nuevo["is_public"] is False
    assert _en_la_web(http_client, nuevo["id"]) is None
    borrador = http_client.get(f"{API}/services/{nuevo['id']}/revisions", headers=e.h[SA]).json()["draft"]
    assert (borrador["status"], borrador["is_public"]) == ("submitted", True)
    r = http_client.post(f"{API}/services/{nuevo['id']}/draft/publish", headers=e.h[SA], json={"edit_version": 1})
    assert r.status_code == 200, r.text
    assert _en_la_web(http_client, nuevo["id"])["title"] == "Recién creado"

    interno = crear(AD, is_public=False)
    assert http_client.get(f"{API}/services/{interno['id']}/revisions", headers=e.h[AD]).json()["draft"] is None
    assert _en_la_web(http_client, crear(SA)["id"]) is not None


def test_eliminar_un_servicio_elimina_sus_versiones(db, http_client, e):
    nuevo = http_client.post(f"{API}/services/", headers=e.h[AD], json={"title": "Fugaz", "slug": uuid4().hex}).json()["id"]
    assert db.query(ServiceRevision).filter_by(service_id=nuevo).count() == 1
    # Otro después: SQLite reutiliza el id del último borrado y otra prueba heredaría su auditoría.
    http_client.post(f"{API}/services/", headers=e.h[AD], json={"title": "Posterior", "slug": uuid4().hex})
    assert http_client.delete(f"{API}/services/{nuevo}", headers=e.h[SA]).status_code == 200
    db.expire_all()
    assert db.query(ServiceRevision).filter_by(service_id=nuevo).count() == 0