"""09-P-05. Historial de generaciones reales con clientes y actores aislados."""

import json
from datetime import datetime

import pytest
from sqlalchemy import select

from app.db.models.audit_log import AuditLog
from app.db.models.client import Client
from app.db.models.integration import Integration
from app.db.models.report import AUTO_TEMPLATE, Report
from app.db.models.report_run import ReportRun
from app.db.models.security_review import SecurityReview
from tests.conftest import API
from tests.test_modulos_por_persona import AD, SA, _apagar, _escenario

pytestmark = pytest.mark.usefixtures("seed_data")
LAST = "/reports/last-exports"


def get(client, env, path, role=AD, code=200):
    response = client.get(API + path, headers=env.h[role])
    assert response.status_code == code, (path, response.status_code)
    return response


def test_seven_downloads_share_six_series_without_reusing_manual_reports(db, http_client):
    e = _escenario(db)
    other = Client(organization_id=e.org, company_name="Segundo")
    manual = Report(organization_id=e.org, title="Manual", report_type="consolidated", client_id=e.c)
    source = Integration(organization_id=e.org, client_id=e.c, connector_type="x",
                         name="Ejemplo", base_url="https://example.invalid")
    db.add_all([other, manual, source])
    db.flush()
    review = SecurityReview(organization_id=e.org, client_id=e.c, integration_id=source.id)
    db.add(review)
    db.commit()
    suffix = f"?client_id={e.c}"
    assert not any(get(http_client, e, LAST).json().values())
    for path in [
        "/reports/consolidated-xlsx" + suffix, "/reports/consolidated-pdf" + suffix,
        "/devices/export-xlsx" + suffix, "/security-reviews/export-xlsx" + suffix,
        f"/security-reviews/{review.id}/pdf", "/support-tickets/export-xlsx" + suffix,
        "/leads/export-xlsx",
    ]:
        assert get(http_client, e, path).content.startswith((b"PK", b"%PDF"))
    rows = db.scalars(select(Report).where(
        Report.organization_id == e.org, Report.template_name == AUTO_TEMPLATE,
    )).all()
    assert len(rows) == 6
    dates = get(http_client, e, LAST + suffix).json()
    assert set(dates) == {"devices", "pipeline", "consolidated", "reviews", "review-pdf", "tickets"}
    assert all(dates.values())
    for row in rows:
        assert row.created_by == e.u[AD] and row.id != manual.id
        assert row.client_id == (None if row.report_type == "pipeline" else e.c)
        assert len(row.runs) == (2 if row.report_type == "consolidated" else 1)
        assert all(r.status == "completed" and r.output_file is None for r in row.runs)
        assert dates[row.report_type] == max(r.finished_at for r in row.runs).isoformat() + "Z"
        for run in row.runs:
            events = db.scalars(select(AuditLog).where(
                AuditLog.organization_id == e.org,
                AuditLog.action == json.loads(run.summary_json)["action"],
            )).all()
            assert [json.loads(event.metadata_json)["run_id"] for event in events] == [run.id]
    different = get(http_client, e, LAST + f"?client_id={other.id}").json()
    assert {k for k, stamp in different.items() if stamp} == {"pipeline"}
    assert [item["id"] for item in get(http_client, e, "/reports/").json()] == [manual.id]
    assert not get(http_client, e, "/reports/runs").json()
    assert http_client.post(f"{API}/reports/{rows[0].id}/run", headers=e.h[AD]).status_code == 404
    spoof = {"organization_id": e.org, "title": "Prueba", "report_type": "tickets", "template_name": AUTO_TEMPLATE}
    assert http_client.post(f"{API}/reports/", headers=e.h[AD], json=spoof).status_code == 422


def test_history_respects_actor_permissions_and_organization(db, http_client):
    e, outsider = _escenario(db), _escenario(db)
    suffix = f"?client_id={e.c}"
    get(http_client, e, "/devices/export-xlsx" + suffix, SA)
    assert not any(get(http_client, e, LAST).json().values())
    assert get(http_client, e, LAST, SA).json()["devices"]
    assert not any(get(http_client, outsider, LAST, SA).json().values())
    get(http_client, outsider, LAST + suffix, SA, 404)
    get(http_client, outsider, "/reports/consolidated-xlsx" + suffix, SA, 404)
    get(http_client, e, LAST + "?client_id=0", AD, 422)
    get(http_client, e, "/support-tickets/export-xlsx" + suffix)
    get(http_client, e, "/reports/consolidated-xlsx" + suffix)
    assert get(http_client, e, LAST + suffix).json()["tickets"]
    assert _apagar(http_client, e, AD, "tickets").status_code == 200
    assert not any(get(http_client, e, LAST + suffix).json().values())
    get(http_client, e, "/reports/consolidated-xlsx" + suffix, AD, 403)
    assert _apagar(http_client, e, AD, "clients").status_code == 200
    get(http_client, e, LAST + suffix, AD, 404)
    assert len(db.scalars(select(ReportRun).join(Report).where(
        Report.organization_id.in_([e.org, outsider.org]),
    )).all()) == 3


def test_audit_fallback_does_not_invent_client_or_save_failed_exports(db, http_client, monkeypatch):
    e = _escenario(db)
    db.add(AuditLog(organization_id=e.org, user_id=e.u[AD], action="support_ticket.export",
                    entity_type="support_tickets", entity_id="count:2", created_at=datetime(2026, 1, 5)))
    db.commit()
    assert get(http_client, e, LAST).json()["tickets"] == "2026-01-05T00:00:00Z"
    suffix = f"?client_id={e.c}"
    assert not get(http_client, e, LAST + suffix).json()["tickets"]

    def fail(*args, **kwargs):
        raise ValueError("Fallo de generación de prueba")

    monkeypatch.setattr("app.modules.reports.services.consolidated_service.generate_consolidated_pdf", fail)
    # El cliente de pruebas devuelve la respuesta HTTP, incluso si el generador falla.
    get(http_client, e, "/reports/consolidated-pdf" + suffix, AD, 500)
    assert not db.scalar(select(Report.id).where(Report.organization_id == e.org))
    assert not get(http_client, e, LAST + suffix).json()["consolidated"]


def test_development_admin_reuses_own_global_series_and_only_visible_clients(db, http_client):
    from app.db.models.business_line import BusinessLine, ClientLine, UserLine

    e = _escenario(db)
    dev = BusinessLine(organization_id=e.org, code="dev", name="Dev", family="dev")
    sec = BusinessLine(organization_id=e.org, code="sec", name="Sec", family="sec")
    other = Client(organization_id=e.org, company_name="Otra área")
    db.add_all([dev, sec, other])
    db.flush()
    db.add_all([UserLine(line_id=dev.id, user_id=e.u[AD]), ClientLine(line_id=dev.id, client_id=e.c),
                ClientLine(line_id=sec.id, client_id=other.id)])
    db.commit()
    suffix = f"?client_id={e.c}"
    for _ in range(2):
        get(http_client, e, "/leads/export-xlsx")
        get(http_client, e, "/support-tickets/export-xlsx" + suffix)
    dates = get(http_client, e, LAST + suffix).json()
    assert {key for key, value in dates.items() if value} == {"tickets", "pipeline"}
    get(http_client, e, LAST + f"?client_id={other.id}", AD, 404)
    get(http_client, e, LAST, SA)
    direct = db.scalars(select(Report).where(
        Report.organization_id == e.org, Report.created_by == e.u[AD],
    )).all()
    assert len(direct) == 2
    assert all(len(item.runs) == 2 for item in direct)
