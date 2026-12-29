"""35-P-04. El equipo propone horas, administración estima y solo el plan confirmado llega a C3."""
from decimal import Decimal

import pytest
from sqlalchemy import select

from app.db.models.audit_log import AuditLog
from app.db.models.enums import RoleCode
from app.db.models.estimate import Estimate, EstimateItem
from app.db.models.organization import Organization
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.user_module_block import UserModuleBlock
from tests.work_orders_util import Caso, usuario

pytestmark = pytest.mark.usefixtures("seed_data")


@pytest.fixture
def case(db, http_client):
    c = Caso(db, http_client)
    p = Project(organization_id=c.org, name="Prueba de costos", client_id=c.cliente.id)
    db.add(p)
    db.flush()
    db.add(ProjectMember(project_id=p.id, user_id=c.tec_u.id))
    db.commit()
    c.pid = p.id
    c.pay = f"/payment-milestones/projects/{p.id}"
    c.path = c.pay + "/estimate"
    _, c.super = usuario(db, http_client, c.org, RoleCode.SUPER_ADMIN)
    return c


def _draft(revision=0):
    return dict(revision=revision, currency="PEN", items=[
        dict(kind="labor", role="Pruebas", hours="2.50", unit_cost="12.71", risk_percent=10),
        dict(kind="infra", role="Entorno", hours=1, unit_cost="4.23", recurring=True),
        dict(kind="license", role="Licencia", hours=2, unit_cost="0.20"),
        dict(kind="support", role="Soporte", hours=3, unit_cost="1.15", recurring=True),
    ])


def _plan():
    return dict(revision=3, confirm=True, amount="100.01", installments=[
        dict(title="Inicio", percent=50), dict(title="Pruebas", percent=30),
        dict(title="Entrega", percent=20, due_date="2027-01-30")])


def _change(c, rev, action):
    return c.post(c.path + "/review", c.super, {"revision": rev, "action": action})


def test_versions_costs_and_visibility(case):
    c = case
    draft = _draft()
    r = c.post(c.path, c.admin, draft)
    assert r.status_code == 201, r.text
    v = r.json()["versions"][0]
    versions = select(Estimate.id).where(Estimate.project_id == c.pid)
    tenants = c.db.scalars(select(EstimateItem.organization_id).where(EstimateItem.estimate_id.in_(versions))).all()
    assert tenants == [c.org] * len(draft["items"])
    assert Decimal(v["one_time"]) == Decimal("35.35")
    assert Decimal(v["monthly"]) == Decimal("7.68")
    assert c.post(c.path, c.admin, draft).status_code == 409
    assert _change(c, 1, "approve").status_code == 409
    assert _change(c, 1, "submit").status_code == 200
    assert c.post(c.path, c.admin, _draft(2)).status_code == 409
    assert _change(c, 2, "approve").status_code == 200
    assert _change(c, 2, "reject").status_code == 409
    assert c.get(c.pay, c.cli).json()["milestones"] == []
    updated = _draft(3)
    updated["items"][0]["unit_cost"] = "14.95"
    result = c.post(c.path, c.admin, updated).json()
    new, old = result["versions"]
    assert old["items"] == v["items"] and old["status"] == "approved" and old["reviewed_at"]
    assert new["status"] == "draft" and new["version"] == 2 and new["revision"] == 4
    assert result["rates"] == [{"role": "Pruebas", "currency": "PEN", "unit_cost": "14.95"}]
    assert _change(c, 4, "submit").status_code == 200
    assert _change(c, 5, "reject").json()["versions"][0]["status"] == "rejected"
    assert c.post(c.path + "/milestones", c.admin, _plan()).status_code == 409


def test_milestones_explicit_balanced_once(case):
    c = case
    assert c.post(c.path, c.admin, _draft()).status_code == 201
    url = c.path + "/milestones"
    assert c.post(url, c.admin, dict(_plan(), revision=1)).status_code == 409
    _change(c, 1, "submit")
    _change(c, 2, "approve")
    for invalid in [dict(confirm=False), dict(confirm=1), dict(amount="0.01"), dict(amount="3.333"),
                    dict(installments=[dict(title="Primer pago", percent=99)]),
                    dict(installments=[dict(title="Primer pago", percent=100), dict(title="Cierre", percent=0)])]:
        assert c.post(url, c.admin, {**_plan(), **invalid}).status_code == 422
    assert not c.get(c.pay, c.cli).json()["milestones"]
    r = c.post(url, c.super, _plan())
    assert r.status_code == 201 and r.json()["has_milestones"], r.text
    assert c.post(url, c.admin, _plan()).status_code == 409
    client = c.get(c.pay, c.cli)
    assert all(k not in client.text for k in ("unit_cost", "12.71", "risk_percent", "one_time", "rates"))
    items = client.json()["milestones"]
    assert len(items) == 3 and all(i["status"] == "pending" for i in items)
    assert sum(Decimal(i["amount"]) for i in items) == Decimal("100.01")
    assert next(i for i in items if i["title"] == "Entrega")["due_date"] == "2027-01-30"
    quote = c.post("/project-docs/from-template", c.admin, {"project_id": c.pid, "template": "cotizacion"})
    assert quote.status_code == 201, quote.text
    doc = quote.json()
    assert (doc["visibility"], doc["status"]) == ("internal", "draft")
    assert "PEN 100.01" in doc["preview_md"]
    assert all(k not in doc["preview_md"] for k in ("12.71", "35.35", "7.68", "unit_cost", "risk_percent"))
    logs = c.db.scalars(select(AuditLog).where(AuditLog.organization_id == c.org,
                        AuditLog.action.like("estimate.%"))).all()
    assert len(logs) == 4 and not any("12.71" in log.metadata_json for log in logs)


def test_access_and_hours(case, db, http_client):
    c = case
    _, partner = usuario(db, http_client, c.org, RoleCode.PARTNER)
    other = Organization(name="Otra empresa", slug=f"otro-{c.org}")
    db.add(other)
    db.commit()
    _, outside = usuario(db, http_client, other.id, RoleCode.SUPER_ADMIN)
    for who, code in [(c.tec, 403), (c.cli, 403), (partner, 403), (outside, 404)]:
        assert c.get(c.path, who).status_code == code
        assert c.post(c.path, who, _draft()).status_code == code
        assert c.post(c.path + "/review", who, {"revision": 1, "action": "approve"}).status_code == code
        assert c.post(c.path + "/milestones", who, _plan()).status_code == code
    from tests.conftest import API
    def suggest(who, **extra):
        return c.h.put(API + c.path + "/hours", headers=who, json={"role": "Revisión", "hours": 2, **extra})
    assert suggest(c.tec2).status_code == 404
    assert suggest(c.cli).status_code == 403
    assert suggest(c.tec, unit_cost=12).status_code == 422
    assert set(suggest(c.tec).json()) == {"role", "hours"}
    assert suggest(c.tec, hours=4).status_code == 200
    proposals = c.get(c.path, c.admin).json()["proposals"]
    assert len(proposals) == 1 and Decimal(proposals[0]["hours"]) == 4
    block = UserModuleBlock(user_id=c.admin_u.id, module="quotes", level="read")
    db.add(block)
    db.commit()
    assert c.get(c.path, c.admin).status_code == 200
    assert c.post(c.path, c.admin, _draft()).status_code == 403
    block.level = "none"
    db.commit()
    assert c.get(c.path, c.admin).status_code == 403
    assert db.scalar(select(Estimate).where(Estimate.project_id == c.pid)) is None
