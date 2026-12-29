"""Los enlaces que alguien escribe y otra persona abre solo pueden ser http(s)."""

from __future__ import annotations

from uuid import uuid4

import pytest

from app.common.enlaces import enlace_web
from app.db.models.catalog_device import CatalogDevice
from app.db.models.collaborator_profile import CollaboratorProfile
from app.db.models.enums import RoleCode
from app.db.models.project_doc import ProjectDoc
from app.db.models.security_review import ReviewFinding
from tests.conftest import API
from tests.test_alcance_por_cliente import _usuario
from tests.test_fichas_colaborador_edicion import URL as FICHAS, esc  # noqa: F401
from tests.test_file_storage import _create_project_doc
from tests.test_revisiones_referencias_ajenas import propia, revision  # noqa: F401

BUENO = "https://example.com/a?b=1#c"
MALOS = ["javascript:alert(1)", " JavaScript:alert(1)", "data:text/html,x", "//example.com/a", "example.com", "https://", "https://a b.com"]


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


def _rechazado(r):
    assert r.status_code == 422 and "https://" in r.json()["detail"], r.text


@pytest.mark.parametrize("malo", [*MALOS, "java\nscript:alert(1)", "http://[mal"])
def test_solo_http_y_https(malo):
    with pytest.raises(Exception) as error:
        enlace_web(malo)
    assert error.value.status_code == 422


def test_vacio_bueno_y_sin_cambios():
    assert (enlace_web(None), enlace_web(""), enlace_web(BUENO)) == (None, None, BUENO)
    assert enlace_web("pendiente", "pendiente") == "pendiente"
    with pytest.raises(Exception) as error:
        enlace_web("", obligatorio=True)
    assert error.value.status_code == 422


@pytest.mark.parametrize("malo", MALOS)
def test_hallazgos_y_adjuntos_de_revision(http_client, admin_token, db, revision, malo):  # noqa: F811
    h, base = _auth(admin_token), f"{API}/security-reviews/{revision}"
    _rechazado(http_client.post(f"{base}/findings", headers=h, json={"severity": "low", "title": "X", "evidence_url": malo}))
    _rechazado(http_client.post(f"{base}/attachments", headers=h, json={"file_url": malo, "filename": "a.pdf"}))
    assert db.query(ReviewFinding).filter_by(review_id=revision).count() == 0


def test_adjunto_de_revision_sin_enlace(http_client, admin_token, revision):  # noqa: F811
    _rechazado(http_client.post(f"{API}/security-reviews/{revision}/attachments", headers=_auth(admin_token),
                                json={"file_url": "", "filename": "a.pdf"}))


def test_editar_un_hallazgo_con_enlace_antiguo(http_client, admin_token, db, revision):  # noqa: F811
    h = _auth(admin_token)
    r = http_client.post(f"{API}/security-reviews/{revision}/findings", headers=h,
                         json={"severity": "low", "title": "X", "evidence_url": BUENO})
    assert r.status_code == 201 and r.json()["evidence_url"] == BUENO, r.text
    fila = db.get(ReviewFinding, r.json()["id"])
    fila.evidence_url = "carpeta compartida"
    db.commit()
    url = f"{API}/security-reviews/findings/{fila.id}"
    r = http_client.patch(url, headers=h, json={"title": "Otro", "evidence_url": "carpeta compartida"})
    assert r.status_code == 200 and r.json()["title"] == "Otro", r.text
    _rechazado(http_client.patch(url, headers=h, json={"evidence_url": MALOS[0]}))
    assert http_client.patch(url, headers=h, json={"evidence_url": ""}).json()["evidence_url"] is None


def test_documentos_de_proyecto(http_client, admin_token, seed_data, db):
    h = _auth(admin_token)
    doc = _create_project_doc(http_client, admin_token, seed_data, db, title=f"Enlaces {uuid4().hex[:6]}")
    nuevo = {"project_id": doc["project_id"], "doc_type_id": doc["doc_type_id"], "title": "Otro"}
    _rechazado(http_client.post(f"{API}/project-docs", headers=h, json={**nuevo, "github_url": MALOS[0]}))
    url = f"{API}/project-docs/{doc['id']}"
    _rechazado(http_client.put(url, headers=h, json={"github_url": MALOS[0]}))
    fila = db.get(ProjectDoc, doc["id"])
    db.refresh(fila)
    assert (fila.github_url, fila.version) == ("https://example.com/contrato.pdf", 1)
    fila.github_url = "pendiente de subir"
    db.commit()
    r = http_client.put(url, headers=h, json={"title": "Con enlace antiguo", "github_url": "pendiente de subir"})
    assert r.status_code == 200 and r.json()["title"] == "Con enlace antiguo", r.text


@pytest.mark.parametrize("campo", ["photo_url", "portfolio_url", "cv_url"])
def test_ficha_de_colaborador(http_client, db, esc, campo):  # noqa: F811
    url = f"{FICHAS}/{esc['ficha']}"
    _rechazado(http_client.patch(url, headers=esc["colab"], json={campo: MALOS[0], "bio": "No se guarda"}))
    ficha = db.get(CollaboratorProfile, esc["ficha"])
    db.refresh(ficha)
    assert (getattr(ficha, campo), ficha.bio) == (None, None)
    # Las rutas internas las pone la plataforma: reenviarlas igual no estorba.
    interna = f"/api/v1/interna/{campo}"
    setattr(ficha, campo, interna)
    db.commit()
    r = http_client.patch(url, headers=esc["colab"], json={campo: interna, "bio": "Se guarda"})
    assert r.status_code == 200 and (r.json()[campo], r.json()["bio"]) == (interna, "Se guarda"), r.text


def test_alta_de_colaborador(http_client, db, esc):  # noqa: F811
    nueva = _usuario(db, esc["org"], RoleCode.COLLABORATOR)
    db.commit()
    datos = {"user_id": nueva.id, "portfolio_url": MALOS[0]}
    _rechazado(http_client.post(f"{FICHAS}/", headers=esc["admin"], json=datos))
    r = http_client.post(f"{FICHAS}/", headers=esc["admin"], json={**datos, "portfolio_url": BUENO})
    assert r.status_code == 201 and r.json()["portfolio_url"] == BUENO, r.text


def test_catalogo_de_equipos(http_client, admin_token, db):
    h, url = _auth(admin_token), f"{API}/catalog/devices"
    datos = {"slug": f"x-{uuid4().hex[:8]}", "brand": "X", "model": "Y", "category": "switch"}
    _rechazado(http_client.post(f"{url}/", headers=h, json={**datos, "datasheet_url": MALOS[0]}))
    assert db.query(CatalogDevice).filter_by(slug=datos["slug"]).count() == 0
    r = http_client.post(f"{url}/", headers=h, json={**datos, "datasheet_url": BUENO})
    assert r.status_code == 201 and r.json()["datasheet_url"] == BUENO, r.text
    _rechazado(http_client.put(f"{url}/{r.json()['id']}", headers=h, json={"datasheet_url": MALOS[0]}))
    _rechazado(http_client.post(f"{url}/{r.json()['id']}/links", headers=h, json={"link_type": "datasheet", "url": MALOS[0]}))
