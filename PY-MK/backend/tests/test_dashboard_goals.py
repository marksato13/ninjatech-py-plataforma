"""Inicio por perfil, filtros vigentes y aislamiento de objetivos personales."""

from datetime import date, datetime
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.core.security import create_access_token
from app.db.models.audit_log import AuditLog
from app.db.models.business_line import BusinessLine, UserLine
from app.db.models.client_service import ClientService
from app.db.models.enums import RoleCode
from app.db.models.service import Service
from app.modules.reports.services.consolidated_service import _period_label
from tests.test_alliance_profit import history, post
from tests.test_menu_por_linea import e as lines  # noqa: F401
from tests.test_modulos_por_persona import AD, SA, _apagar, _escenario
from tests.test_seguimiento import API, _auth, _usuario, mundo, org  # noqa: F401

GOALS = API + "/dashboard-goals"
pytestmark = pytest.mark.usefixtures("seed_data")


@pytest.fixture
def project_profit(db, http_client, org, mundo):
    # El usuario y la empresa son propios del caso. La suite comparte SQLite.
    partners = []
    base = API + "/alliances"
    project = base + f"/projects/{mundo['p_infra']}"
    for _ in range(2):
        code = uuid4().hex[:12]
        user = _usuario(db, org, RoleCode.PARTNER, f"ally-{code}@example.test")
        partner = post(http_client, base + "/partners", mundo["h"], {"name": f"Aliado {code}"})
        post(http_client, project + "/assignments", mundo["h"],
             {"partner_id": partner["id"], "user_id": user.id})
        partners.append((partner["id"], _auth(create_access_token(user.email))))
    return project, partners


def test_each_profile_keeps_only_its_goals(db, http_client, mundo, org, project_profit):
    director = _usuario(db, org, RoleCode.SUPER_ADMIN, "director-inicio@example.test")
    _, ((_, partner), (_, other)) = project_profit
    profiles = (
        (_auth(create_access_token(director.email)), "direction"),
        (mundo["h"], "operations"),
        (_auth(mundo["t_miembro"]), "work"),
        (_auth(mundo["t_a"]), "client"),
        (partner, "partner"),
    )
    for i, (headers, metric) in enumerate(profiles):
        value = {"metric": metric, "scope": "todo", "target": i}
        assert http_client.put(GOALS, headers=headers, json=value).status_code == 200
        assert history(http_client, GOALS, headers) == [value]
        for _, forbidden in profiles:
            if forbidden == metric or (metric == "direction" and forbidden == "operations"):
                continue
            blocked = dict(value, metric=forbidden)
            assert http_client.put(GOALS, headers=headers, json=blocked).status_code == 403
    for other_user in [other, _auth(mundo["t_b"]), _auth(mundo["t_ajeno"])]:
        assert history(http_client, GOALS, other_user) == []
    assert http_client.get(GOALS).status_code == 401


def test_goal_update_is_audited_and_rechecks_visible_modules(db, http_client):
    a, b = _escenario(db), _escenario(db)
    h = a.h[AD]
    base = {"metric": "operations", "scope": "todo", "target": 0}
    for bad in [{"user_id": b.u[AD]}, {"organization_id": b.org}, {"target": -1}, {"target": 1.5},
                {"target": True}, {"target": 1000000}, {"scope": "otro"}, {"metric": "inventado"}]:
        assert http_client.put(GOALS, headers=h, json={**base, **bad}).status_code == 422
    for value in [1, 0, 0]:
        assert http_client.put(GOALS, headers=h, json=dict(base, target=value)).status_code == 200
    assert history(http_client, GOALS, h) == [base]
    assert history(http_client, GOALS, b.h[AD]) == []
    assert history(http_client, GOALS, a.h[SA]) == []
    assert _apagar(http_client, a, AD, "projects", "tickets").status_code == 200
    assert history(http_client, GOALS, h) == []
    assert http_client.put(GOALS, headers=h, json=base).status_code == 403
    for path in ["/dashboard/summary", "/reports/consolidated-xlsx", "/reports/consolidated-pdf"]:
        assert http_client.get(API + path, headers=h, params={"client_id": a.c}).status_code == 403
    assert _apagar(http_client, a, AD).status_code == 200
    assert http_client.put(GOALS, headers=h, json=dict(base, target=None)).status_code == 200
    assert history(http_client, GOALS, h) == []
    actions = db.scalars(select(AuditLog.action).where(AuditLog.user_id == a.u[AD],
                         AuditLog.entity_type == "dashboard_goal").order_by(AuditLog.id))
    assert list(actions) == ["goal.saved", "goal.saved", "goal.cleared"]


def test_goal_family_is_not_a_permission(http_client, lines):
    assert http_client.get(API + "/dashboard/summary", headers=lines.h["dev"]).status_code == 403
    for extension in ("xlsx", "pdf"):
        response = http_client.get(f"{API}/reports/consolidated-{extension}", headers=lines.h["dev"],
                                   params={"client_id": 1})
        assert response.status_code == 403
    for actor, allowed, other in [("dev", "dev", "sec"), ("sec", "sec", "dev")]:
        for metric, scope, code in [(allowed, allowed, 200), (other, other, 403),
                                    (allowed, "todo", 403), ("operations", other, 403)]:
            payload = dict(metric=metric, scope=scope, target=3)
            assert http_client.put(GOALS, headers=lines.h[actor], json=payload).status_code == code


def test_partner_counts_exclude_other_private_deliveries(http_client, mundo, project_profit):
    _, ((_, north), (_, south)) = project_profit
    path = API + "/alliances/projects"
    detail = f"{path}/{mundo['p_infra']}"
    for user, shared in ((north, True), (north, False), (south, False)):
        assignment, = history(http_client, detail, user)["assignments"]
        post(http_client, detail + "/deliveries", mundo["h"],
             dict(assignment_id=assignment["id"], title="Entrega de prueba", shared=shared))
    for user, own, shared in ((north, 2, 0), (south, 1, 1)):
        detail_row, = history(http_client, path, user)
        assert set(detail_row) == {"id", "name"}
        row, = history(http_client, path + "?with_counts=true", user)
        assert row == dict(detail_row, assignments_count=1, own_deliveries_count=own,
                           shared_deliveries_count=shared)


def test_only_current_services_count_and_once(db, http_client):
    org = _escenario(db)
    for family, start, end in (("sec", date(2099, 1, 1), None), ("sec", None, date(2001, 1, 1)),
                               ("dev", None, None), ("dev", None, None)):
        slug = uuid4().hex[:12]
        line = BusinessLine(organization_id=org.org, family=family, code=slug, name=slug)
        db.add(line)
        db.flush()
        db.add(UserLine(user_id=org.u[AD], line_id=line.id))
        service = Service(organization_id=org.org, line_id=line.id, title=slug, slug=slug,
                          price_label="S/ 20", summary="Prueba", description="Ejemplo")
        db.add(service)
        db.flush()
        db.add(ClientService(client_id=org.c, service_id=service.id, starts_at=start, ends_at=end))
    db.commit()
    row, = history(http_client, API + "/clients/", org.h[SA])
    assert row["service_families"] == ["dev"]
    assert _apagar(http_client, org, AD, "services").status_code == 200
    row, = history(http_client, API + "/clients/", org.h[AD])
    assert row["service_families"] is None


def test_consolidated_label_stays_in_lima():
    assert _period_label(datetime(2026, 12, 14, 5), datetime(2026, 12, 15, 4, 59, 59, 999999)) == (
        "2026-12-14 — 2026-12-14")
    assert _period_label(None, datetime(2026, 12, 15)) == "Hasta 2026-12-15"


def test_migration_adds_and_removes_only_the_goal_table():
    from importlib import import_module

    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from sqlalchemy import create_engine, inspect

    from app.db.models.dashboard_goal import DashboardGoal

    migration = import_module("app.db.migrations.versions.20261221_12_dashboard_goals")
    engine = create_engine("sqlite://")
    with engine.begin() as connection:
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
            schema = inspect(connection)
            assert {c["name"] for c in schema.get_columns("dashboard_goals")} == set(DashboardGoal.__table__.c.keys())
            assert schema.get_unique_constraints("dashboard_goals")[0]["column_names"] == [
                "organization_id", "user_id", "role_code", "metric", "scope",
            ]
            migration.downgrade()
            assert not inspect(connection).has_table("dashboard_goals")
    engine.dispose()
