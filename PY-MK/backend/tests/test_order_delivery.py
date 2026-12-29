"""11-P-11 · La aprobación del expediente no da acceso ni ejecuta el pase."""

from datetime import timedelta

import pytest
from sqlalchemy import func, select

from app.core.time_utils import utcnow
from app.db.models.audit_log import AuditLog
from app.db.models.client_profile import ClientProfile
from app.db.models.doc_type import DocType
from app.db.models.enums import DocStatus, DocVisibility, RoleCode
from app.db.models.order_delivery import OrderDelivery
from app.db.models.organization import Organization
from app.db.models.project import Project
from app.db.models.project_doc import ProjectDoc
from app.db.models.project_plan import ProjectPlan
from app.db.models.user_module_block import UserModuleBlock
from app.db.models.work_window import WorkWindow
from app.modules.work_orders.services.work_order_service import hoy
from tests.conftest import API
from tests.work_orders_util import Caso, usuario

pytestmark = pytest.mark.usefixtures("seed_data")


@pytest.fixture
def setup(db, http_client):
    c = Caso(db, http_client)
    c.oid = c.orden()
    p = Project(organization_id=c.org, name="Web piloto", client_id=c.cliente.id)
    db.add(p)
    db.commit()
    c.project = p
    c.base = f"/work-orders/{c.oid}/projects"
    r = c.h.patch(f"{API}{c.base}", json={"add": [p.id], "remove": []}, headers=c.admin)
    assert r.status_code == 200, r.text
    c.path = f"{c.base}/{p.id}/delivery"
    c.manager, c.reviewer = usuario(db, http_client, c.org, RoleCode.SUPER_ADMIN)
    return c


def _doc(c, title="Entrega", project=None):
    kind = c.db.scalar(select(DocType))
    if not kind:
        kind = DocType(name="Expediente de entrega")
        c.db.add(kind)
        c.db.flush()
    doc = ProjectDoc(project_id=project or c.project.id, title=title, preview_md="Evidencia de prueba.",
                     doc_type_id=kind.id, status=DocStatus.ACTIVE,
                     verified_by=c.manager.id, verified_at=utcnow(), created_by=c.admin_u.id)
    c.db.add(doc)
    c.db.commit()
    return doc


def _body(c, doc=None, profile="web", support=False):
    res = c.get(c.path, c.admin)
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["quote_version"] == 1 and "Instalar" in data["scope"]
    rows = data["profiles"][profile] + ([data["sla"]] if support else [])
    return {"revision": 0, "was_approved": False, "content": {
        "profile": profile, "support": support, "artifact": "1.0", "scope": data["scope"],
        "evidence": [{"code": x["code"], "document_id": doc.id, "version": doc.version} for x in rows] if doc else [],
    }}


def _count(c):
    return c.db.scalar(select(func.count()).select_from(OrderDelivery).where(OrderDelivery.work_order_id == c.oid))


def test_version_review_history_and_audit(setup):
    c = setup
    payload = _body(c, _doc(c))
    payload["content"]["evidence"].append({"code": "extra-acta", "label": "Anexo de cierre",
                                          "exception": "Sin anexos en este contrato."})
    r = c.post(c.path, c.admin, payload)
    assert r.status_code == 201, r.text
    assert not r.json()["can_approve"] and not r.json()["issues"]
    saved = c.db.scalar(select(OrderDelivery).where(OrderDelivery.work_order_id == c.oid))
    assert "client_approved_at" not in saved.baseline["documents"][0]
    assert not c.get(c.path, c.admin).json()["stale"]
    approve = c.path + "/approve"
    assert c.post(approve, c.admin, {"revision": 1}).status_code == 403
    assert not c.get(c.path, c.admin).json()["history"][0]["approved_by"]
    assert c.post(c.path, c.admin, payload).status_code == 409
    assert c.get(c.path, c.reviewer).json()["can_approve"]
    r = c.post(approve, c.reviewer, {"revision": 1})
    assert r.status_code == 200 and r.json()["history"][0]["approved_by"] == c.manager.id
    assert c.post(approve, c.reviewer, {"revision": 1}).status_code == 409
    payload["revision"] = 1
    payload["content"]["scope"] = "Entrega revisada y ampliada"
    assert c.post(c.path, c.admin, payload).status_code == 409  # revisión en otra pestaña
    payload["was_approved"] = True
    r = c.post(c.path, c.admin, payload)
    assert r.status_code == 201 and _count(c) == 2
    new, old = r.json()["history"]
    assert new["approved_by"] is None and old["approved_at"] and new["revision"] == 2
    assert old["content"]["scope"] != new["content"]["scope"]
    # Una observación posterior del cliente retira la evidencia incluso sin cambiar el archivo.
    doc = c.db.get(ProjectDoc, new["documents"][0]["id"])
    doc.client_decision = "changes_requested"
    c.db.commit()
    assert c.get(c.path, c.admin).json()["stale"]
    assert c.post(approve, c.reviewer, {"revision": 2}).status_code == 409
    assert c.post(approve, c.reviewer, {"revision": 1}).status_code == 409
    logs = c.db.scalars(select(AuditLog).where(AuditLog.organization_id == c.org,
                       AuditLog.action.like("work_order.delivery_%"))).all()
    assert len(logs) == 3 and all("Entrega" not in log.metadata_json for log in logs)


def test_profiles_and_incomplete_requirements(setup):
    c = setup
    data = c.get(c.path, c.admin).json()
    assert {p: len(rows) for p, rows in data["profiles"].items()} == {"web": 5, "managed": 8, "cloud": 11, "ot": 12}
    body = _body(c, profile="cloud", support=True)
    rows = body["content"]["evidence"]
    rows.append({"code": "qa", "exception": "Omitir evidencia sin revisión"})
    assert c.post(c.path, c.admin, body).status_code == 422
    rows[:] = [{"code": "qa"}, {"code": "qa"}]
    assert c.post(c.path, c.admin, body).status_code == 422
    rows[:] = []
    assert _count(c) == 0
    r = c.post(c.path, c.admin, body)
    assert r.status_code == 201 and len(r.json()["history"][0]["content"]["evidence"]) == 12
    assert any("ventana" in s for s in r.json()["issues"])
    assert c.post(c.path + "/approve", c.reviewer, {"revision": 1}).status_code == 409
    assert not c.get(c.path, c.reviewer).json()["history"][0]["approved_at"]


def test_only_authorized_project_and_verified_versions(setup):
    c = setup
    other = Project(organization_id=c.org, name="Otra empresa", client_id=c.otro.id)
    c.db.add(other)
    c.db.commit()
    assert c.get(f"{c.base}/{other.id}/delivery", c.admin).status_code == 404
    doc = _doc(c, project=other.id)
    payload = _body(c, doc)
    assert c.post(c.path, c.admin, payload).status_code == 404
    doc = _doc(c)
    payload = _body(c, doc)
    doc.expires_on = hoy() - timedelta(days=1)
    c.db.commit()
    assert c.post(c.path, c.admin, payload).status_code == 404 and _count(c) == 0
    doc.expires_on = None
    doc.version = 2
    c.db.commit()
    assert c.post(c.path, c.admin, payload).status_code == 409 and _count(c) == 0
    assert c.post(c.path, c.admin, _body(c, doc)).status_code == 201
    doc.version += 1
    c.db.commit()
    view = c.get(c.path, c.reviewer).json()
    assert view["stale"] and not view["can_approve"]
    assert c.post(c.path + "/approve", c.reviewer, {"revision": 1}).status_code == 409
    assert view["history"][0]["documents"][0]["version"] == 2


def test_deny_by_role_org_module_and_input(setup):
    c = setup
    payload = _body(c)
    _, partner = usuario(c.db, c.h, c.org, RoleCode.PARTNER)
    external_org = Organization(name="Ejemplo externo", slug=f"externa-{c.org}")
    c.db.add(external_org)
    c.db.flush()
    _, external = usuario(c.db, c.h, external_org.id, RoleCode.SUPER_ADMIN)
    for token, code in [(c.cli, 403), (c.tec, 403), (partner, 403), (external, 404)]:
        assert c.get(c.path, token).status_code == code
        assert c.post(c.path, token, payload).status_code == code
        assert c.post(c.path + "/approve", token, {"revision": 1}).status_code == code
    assert c.post(c.path, c.admin, {**payload, "approved_by": c.manager.id}).status_code == 422
    payload["content"]["scope"] = "clave: ejemplo"
    assert c.post(c.path, c.admin, payload).status_code == 422
    payload["content"]["scope"] = "Nuevo sitio"
    block = UserModuleBlock(user_id=c.admin_u.id, module="projects", level="read")
    c.db.add(block)
    c.db.commit()
    assert c.get(c.path, c.admin).status_code == 200
    assert c.post(c.path, c.admin, payload).status_code == 403
    block.level = "none"
    c.db.commit()
    assert c.get(c.path, c.admin).status_code == 403 and _count(c) == 0


def test_ot_separate_plant_approval_and_change_of_plan(setup):
    c = setup
    now = utcnow()
    window = WorkWindow(organization_id=c.org, project_id=c.project.id, requested_by_user_id=c.admin_u.id,
                        title="Cambio acordado", change_description="Cambio en laboratorio", rollback_plan="Revertir",
                        starts_at=now, ends_at=now + timedelta(hours=1), status="requested")
    c.db.add(window)
    c.db.commit()
    body = _body(c, _doc(c), profile="ot")
    body["content"]["window_id"] = window.id
    assert c.post(c.path, c.admin, body).status_code == 404
    window.status, window.client_decision_at = "approved", now
    client_user = c.db.scalar(select(ClientProfile.user_id).where(ClientProfile.client_id == c.cliente.id))
    window.client_decision_by_user_id = client_user
    c.db.commit()
    assert c.post(c.path, c.admin, body).status_code == 201
    assert c.post(c.path + "/approve", c.reviewer, {"revision": 1}).status_code == 409
    act = _doc(c, "Acta de planta")
    act.visibility = DocVisibility.CLIENT
    c.db.commit()
    body["content"]["evidence"][-1]["document_id"] = act.id
    body["revision"] = 1
    assert c.post(c.path, c.admin, body).status_code == 201
    denied = c.post(c.path + "/approve", c.reviewer, {"revision": 2})
    assert denied.status_code == 409 and "portal" in denied.json()["detail"]
    act.client_decision = "approved"
    act.client_decision_by = client_user
    act.client_decision_at = utcnow()
    c.db.commit()
    # Se incorpora la firma del cliente en una revisión explícita antes de la firma interna.
    assert c.post(c.path + "/approve", c.reviewer, {"revision": 2}).status_code == 409
    body["revision"] = 2
    assert c.post(c.path, c.admin, body).status_code == 201
    assert c.post(c.path + "/approve", c.reviewer, {"revision": 3}).status_code == 200
    c.db.add(ProjectPlan(organization_id=c.org, project_id=c.project.id, revision=1,
                         status="approved", formality_level="alta"))
    c.db.commit()
    view = c.get(c.path, c.admin).json()
    assert view["stale"] and view["history"][0]["approved_at"]
