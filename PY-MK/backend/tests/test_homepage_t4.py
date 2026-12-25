from base64 import b64decode
from pathlib import Path

from sqlalchemy import select

from app.common.storage import storage
from app.core.config import settings
from app.db.models.audit_log import AuditLog
from app.db.models.enums import RoleCode
from app.db.models.organization import Organization
from app.db.models.service import Service
from tests.test_modulos_por_persona import _escenario

API = "/api/v1/services/homepage"
PNG = b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l4sAAAAASUVORK5CYII=")


def test_portada_roles_orden_retirada_y_medios(http_client, db, seed_data, monkeypatch, tmp_path):
    scenario = _escenario(db)
    session = scenario.h[RoleCode.SUPER_ADMIN]
    org_id = scenario.org
    monkeypatch.setattr(settings, "homepage_organization_id", org_id)
    monkeypatch.setattr(storage, "root", tmp_path)

    foreign = Organization(name="Otra portada", slug="otra-portada")
    db.add(foreign)
    db.flush()
    first = Service(organization_id=org_id, title="Primero", slug="primero")
    second = Service(organization_id=org_id, title="Segundo", slug="segundo")
    private = Service(organization_id=org_id, title="Privado", slug="privado", is_public=False)
    other = Service(organization_id=foreign.id, title="Ajeno", slug="ajeno", homepage_position=0)
    db.add_all([first, second, private, other])
    db.commit()

    def select_services(*ids):
        rows = http_client.get(f"{API}/manage", headers=session).json()
        selected = sorted((row for row in rows if row["position"] is not None), key=lambda row: row["position"])
        return http_client.put(
            f"{API}/manage", headers=session,
            json={"service_ids": ids, "expected_service_ids": [row["id"] for row in selected]},
        )

    for role in (RoleCode.ADMIN, RoleCode.COLLABORATOR, RoleCode.CLIENT):
        assert http_client.put(f"{API}/manage", headers=scenario.h[role], json={"service_ids": [], "expected_service_ids": []}).status_code == 403
    assert http_client.get(f"{API}/manage").status_code == 401
    assert select_services(other.id).status_code == 404
    response = select_services(private.id)
    assert response.status_code == 422
    assert response.json()["detail"] == "Selecciona únicamente servicios activos y públicos"
    assert http_client.get(API).json() == []
    assert select_services(second.id, first.id).status_code == 200
    assert [item["slug"] for item in http_client.get(API).json()] == ["segundo", "primero"]
    url = f"{API}/manage/{first.id}/media/light-image"
    assert http_client.post(url, headers=session, files={"file": ("fake.png", b"fake", "image/png")}).status_code == 415
    assert http_client.post(url, headers=session, files={"file": ("cover.png", PNG, "image/png")}).status_code == 200
    assert http_client.get(url).status_code == 401
    assert http_client.get(url, headers=session).content == PNG
    public = f"{API}/media/{first.id}/light-image"
    assert http_client.get(public).content == PNG
    assert http_client.get(public).headers["cache-control"] == "no-store"

    def unlink_fails(*args, **kwargs):
        raise PermissionError("simulado")

    with monkeypatch.context() as patch:
        patch.setattr(Path, "unlink", unlink_fails)
        assert http_client.delete(url, headers=session).status_code == 200
    assert http_client.get(public).status_code == 404
    assert http_client.post(url, headers=session, files={"file": ("cover.png", PNG, "image/png")}).status_code == 200
    assert select_services(second.id).status_code == 200
    assert http_client.get(public).status_code == 404
    assert http_client.get(url, headers=session).content == PNG
    assert select_services(first.id).status_code == 200
    assert [item["slug"] for item in http_client.get(API).json()] == ["primero"]
    db.refresh(first)
    first.active = False
    db.commit()
    assert http_client.get(API).json() == []
    assert http_client.get(public).status_code == 404
    actions = db.scalars(select(AuditLog.action).where(AuditLog.organization_id == org_id)).all()
    assert actions.count("service.homepage.selection_updated") == 3
    assert actions.count("service.homepage.media_removed") == 1


def test_portada_conserva_destacado_no_elegible_y_rechaza_edicion_obsoleta(http_client, db, seed_data, monkeypatch):
    scenario = _escenario(db)
    session = scenario.h[RoleCode.SUPER_ADMIN]
    monkeypatch.setattr(settings, "homepage_organization_id", scenario.org)
    rows = [
        Service(organization_id=scenario.org, slug=slug, title=slug, homepage_position=position, is_public=public)
        for slug, position, public in (("uno", 0, True), ("oculto", 1, False), ("dos", 2, True),
                                       ("tres", None, True), ("privado", None, False))
    ]
    db.add_all(rows)
    db.commit()
    one, hidden, two, three, private = [row.id for row in rows]

    def put(expected, selection):
        return http_client.put(
            f"{API}/manage", headers=session,
            json={"service_ids": selection, "expected_service_ids": expected},
        )

    initial = [one, hidden, two]
    ordered = [two, hidden, one, three]
    result = put(initial, ordered)
    assert result.status_code == 200
    assert next(row for row in result.json() if row["id"] == hidden)["position"] == 1
    assert put(initial, [one]).status_code == 409
    assert put(ordered, [*ordered, private]).status_code == 422
    assert [row["slug"] for row in http_client.get(API).json()] == ["dos", "uno", "tres"]
    assert put(ordered, [two, one, three]).status_code == 200
    assert put([two, one, three], ordered).status_code == 422


def test_mensajes_de_portada_preservan_sus_caracteres():
    from ast import Constant, parse, walk

    reglas = Path(__file__).resolve().parents[1] / "app/modules/services/services/homepage_service.py"
    literals = [node.value for node in walk(parse(reglas.read_text(encoding="utf-8"))) if isinstance(node, Constant)]
    assert literals.count("Organización no encontrada") == 1
    assert literals.count("Selecciona únicamente servicios activos y públicos") == 1
    assert literals.count("Variante no válida") == 2
    assert literals.count("Retira primero la animación de este tema") == 1
