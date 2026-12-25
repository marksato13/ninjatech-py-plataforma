"""Editar, cambiar la foto y borrar una ficha: límites, registro y aislamiento."""

from __future__ import annotations

import json

import pytest

from app.common.storage import storage
from app.db.models.audit_log import AuditLog
from app.db.models.collaborator_profile import CollaboratorProfile
from app.db.models.enums import RoleCode
from tests.test_alcance_por_cliente import _org, _usuario, create_access_token

URL = "/api/v1/collaborators"
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def _cabecera(usuario, rol):
    return {"Authorization": f"Bearer {create_access_token(usuario.email, extra={'role': rol.value})}"}


@pytest.fixture
def esc(db):
    org, otra = _org(db), _org(db)
    admin, colab = _usuario(db, org, RoleCode.SUPER_ADMIN), _usuario(db, org, RoleCode.COLLABORATOR)
    ajeno = _usuario(db, otra, RoleCode.SUPER_ADMIN)
    ficha = CollaboratorProfile(user_id=colab.id, position_title="Redes")
    db.add(ficha)
    db.commit()
    return {
        "org": org, "ficha": ficha.id, "colab_id": colab.id,
        "admin": _cabecera(admin, RoleCode.SUPER_ADMIN), "colab": _cabecera(colab, RoleCode.COLLABORATOR),
        "ajeno": _cabecera(ajeno, RoleCode.SUPER_ADMIN),
    }


def _registros(db, esc, accion):
    return db.query(AuditLog).filter_by(organization_id=esc["org"], action=accion, entity_id=str(esc["ficha"])).all()


def test_un_texto_demasiado_largo_se_explica_y_no_se_guarda(http_client, esc):
    url = f"{URL}/{esc['ficha']}"
    r = http_client.patch(url, headers=esc["admin"], json={"bio": "x" * 256, "position_title": "Otro"})
    assert r.status_code == 422
    assert r.json()["detail"] == "La descripción admite hasta 255 caracteres"
    ficha = next(f for f in http_client.get(f"{URL}/", headers=esc["admin"]).json() if f["id"] == esc["ficha"])
    assert (ficha["bio"], ficha["position_title"]) == (None, "Redes")
    assert http_client.patch(url, headers=esc["admin"], json={"bio": "x" * 255}).status_code == 200


def test_el_alta_tambien_respeta_el_limite(http_client, db, esc):
    nueva = _usuario(db, esc["org"], RoleCode.COLLABORATOR)
    r = http_client.post(f"{URL}/", headers=esc["admin"], json={"user_id": nueva.id, "position_title": "x" * 121})
    assert r.status_code == 422
    assert r.json()["detail"] == "El cargo admite hasta 120 caracteres"


def test_editar_registra_los_campos_cambiados_sin_su_contenido(http_client, db, esc):
    url = f"{URL}/{esc['ficha']}"
    assert http_client.patch(url, headers=esc["colab"], json={"bio": "Texto propio", "position_title": "Redes"}).status_code == 200
    registros = _registros(db, esc, "collaborator.updated")
    assert [json.loads(r.metadata_json) for r in registros] == [{"campos": ["bio"]}]
    # Guardar sin cambios no deja otra entrada.
    assert http_client.patch(url, headers=esc["colab"], json={"bio": "Texto propio"}).status_code == 200
    assert len(_registros(db, esc, "collaborator.updated")) == 1


def test_cada_foto_nueva_tiene_su_direccion(http_client, db, esc, tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "root", tmp_path)
    subir = lambda: http_client.post(  # noqa: E731
        f"{URL}/{esc['ficha']}/photo", headers=esc["colab"], files={"file": ("foto.png", PNG, "image/png")})
    primera, segunda = subir(), subir()
    assert primera.status_code == segunda.status_code == 200, segunda.text
    assert primera.json()["photo_url"] != segunda.json()["photo_url"]
    assert http_client.get(segunda.json()["photo_url"], headers=esc["colab"]).content == PNG
    assert len(_registros(db, esc, "collaborator.photo_updated")) == 2


def test_borrar_registra_y_no_alcanza_a_otra_organizacion(http_client, db, esc):
    url = f"{URL}/{esc['ficha']}"
    assert http_client.delete(url, headers=esc["ajeno"]).status_code == 404
    assert http_client.patch(url, headers=esc["ajeno"], json={"bio": "x"}).status_code == 404
    assert http_client.delete(url, headers=esc["colab"]).status_code == 403
    assert _registros(db, esc, "collaborator.deleted") == []
    assert http_client.delete(url, headers=esc["admin"]).status_code == 200
    assert [json.loads(r.metadata_json) for r in _registros(db, esc, "collaborator.deleted")] == [{"user_id": esc["colab_id"]}]