"""35-P-07. Sin acuerdos implícitos, duplicados de horas ni cambios sin permiso."""
from datetime import date, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.db.models.client_system import ClientSystem
from app.db.models.enums import RoleCode, TicketPriority
from app.db.models.maintenance import MaintenanceAgreement
from app.db.models.organization import Organization
from app.db.models.project import Project
from app.db.models.project_task import ProjectTask
from app.db.models.support_ticket import SupportTicket, SupportTicketEvent
from app.db.models.time_entry import TimeEntry
from app.db.models.user_module_block import UserModuleBlock
from tests.conftest import API
from tests.work_orders_util import Caso, usuario

pytestmark = pytest.mark.usefixtures("seed_data")
POLICY = dict(plan="operativo", included_hours=2, critical=1, high=2, medium=4, low=8,
              include_warranty=False, include_changes=False, overage="approve", holidays=["2026-12-08"])


@pytest.fixture
def case(db, http_client):
    c = Caso(db, http_client)
    system = ClientSystem(name="Taller de prueba", organization_id=c.org, client_id=c.cliente.id,
                          status="en_produccion", warranty_until=date(2026, 12, 1))
    db.add(system)
    db.commit()
    c.system = system
    c.path = f"/client-systems/{system.id}/maintenance?month=2026-12"
    c.save = lambda user, v=0, **changes: http_client.put(API + c.path, headers=user,
        json={"revision": v, "policy": {**POLICY, **changes}})
    return c


def test_reporte_mensual_y_respuesta_sin_multiplicar_minutos(db, case):
    c = case
    p = Project(name="Sistema", organization_id=c.org, client_id=c.cliente.id)
    db.add(p)
    db.flush()
    def ticket(kind, day, count, client=None):
        t = SupportTicket(organization_id=c.org, system_id=c.system.id, client_id=client or c.cliente.id,
                          title=kind, kind=kind, priority=TicketPriority.HIGH, opened_at=day)
        db.add(t)
        db.flush()
        task = ProjectTask(project_id=p.id, organization_id=c.org, assigned_user_id=c.tec_u.id,
                           title="Soporte", ticket_id=t.id)
        db.add(task)
        db.flush()
        for _ in range(count):
            db.add(TimeEntry(organization_id=c.org, user_id=c.tec_u.id, project_id=p.id, task_id=task.id,
                             work_date=date(2026, 12, 9), minutes=60))
        db.add(TimeEntry(organization_id=c.org, user_id=c.tec_u.id, project_id=p.id, task_id=task.id,
                         work_date=date(2027, 1, 2), minutes=90))
        return t
    opened = datetime(2026, 12, 7, 21)
    a = ticket("incidencia", opened, 2)
    previous = ticket("incidencia", datetime(2026, 12, 1, 4, 59), 1)
    change = ticket("cambio", opened, 1)
    ticket("incidencia", opened, 1, c.otro.id)
    ticket("incidencia", datetime(2026, 12, 1, 5), 1)
    for kind, dt in [("status_change", opened), ("team_reply", datetime(2026, 12, 9, 15)),
                     ("team_reply", opened + timedelta(days=3))]:
        db.add(SupportTicketEvent(ticket_id=a.id, event_type=kind, created_at=dt, user_id=c.admin_u.id))
    db.commit()
    blank = c.get(c.path, c.admin)
    assert blank.status_code == 200, blank.text
    assert blank.json()["policy"] is None and blank.json()["remaining_minutes"] is None
    r = c.save(c.admin)
    assert r.status_code == 200, r.text
    d = r.json()
    rows = {t["id"]: t for t in d["tickets"]}
    assert len(rows) == 4 and rows[a.id]["sla"] == "on_time"
    assert rows[a.id]["first_response_at"] == rows[a.id]["due_at"] == "2026-12-09T15:00:00"
    assert rows[previous.id]["sla"] == "previous" and rows[change.id]["sla"] == "excluded"
    assert d["used_minutes"] == 120 and d["excluded_minutes"] == 180
    assert d["excess_minutes"] == 0 and d["remaining_minutes"] == 0
    assert c.save(c.admin, 0, include_warranty=True).status_code == 409
    updated = c.save(c.admin, 1, include_warranty=True, include_changes=True).json()
    assert updated["used_minutes"] == 300 and updated["excess_minutes"] == 180
    assert c.get(c.path.replace("2026-12", "2027-01"), c.admin).json()["revision"] == 0
    assert c.save(c.admin, 2, high=0).status_code == 422
    assert c.save(c.admin, 2, high=10).status_code == 422
    assert c.save(c.admin, 2, included_hours=1.5).status_code == 422
    assert c.save(c.admin, 2, holidays=["2026-12-08"] * 2).status_code == 422


def test_solo_administracion_con_acceso_y_organizacion_correcta(db, case):
    c = case
    key = uuid4().hex[:12]
    other = Organization(name=f"Organización de prueba SLA {key}", slug=f"sla-{key}")
    db.add(other)
    db.commit()
    _, external = usuario(db, c.h, other.id, RoleCode.SUPER_ADMIN)
    _, partner = usuario(db, c.h, c.org, RoleCode.PARTNER)
    for who, code in [(c.tec, 403), (c.cli, 403), (partner, 403), (external, 404)]:
        assert c.get(c.path, who).status_code == code
        assert c.save(who).status_code == code
    db.add(UserModuleBlock(user_id=c.admin_u.id, module="tickets", level="none"))
    db.commit()
    assert c.get(c.path, c.admin).status_code == 403
    assert c.save(c.admin).status_code == 403
    assert not db.scalar(select(MaintenanceAgreement).where(MaintenanceAgreement.system_id == c.system.id))


def test_en_formacion_no_sale_al_publico_y_se_exige_meta(case):
    c = case
    base = dict(title="Taller futuro", slug="taller-futuro", readiness="training",
                tools=["OpenTofu"], is_public=True, active=True)
    assert c.post("/services/", c.admin, base).status_code == 422
    result = c.post("/services/", c.admin, {**base, "training_goal": "Restaurar un entorno de ensayo"})
    assert result.status_code == 201, result.text
    item = result.json()
    assert not item["active"] and not item["is_public"] and item["readiness"] == "training"
    assert next(r for r in c.get("/services/", c.admin).json() if r["id"] == item["id"])["tools"] == ["OpenTofu"]
    assert item["id"] not in {i["id"] for i in c.get("/services/", c.cli).json()}
    assert item["id"] not in {i["id"] for i in c.h.get(API + "/services/").json()}

def test_preparacion_requiere_aprobacion_y_respeta_privacidad(db, http_client):
    from tests.test_servicios_borrador_aprobacion import _escenario, _guardar, _publicar
    e = _escenario(db)
    data = {"offer_details": {"kind": "service"}, "readiness": "training", "training_goal": "Validar en laboratorio",
            "tools": ["Simulador"]}
    assert _guardar(http_client, e, **data).status_code == 422
    assert _guardar(http_client, e, **data, active=False, is_public=True).status_code == 422
    _publicar(http_client, e, **data, active=False, is_public=False)
    assert e.s not in {row["id"] for row in http_client.get(API + "/services/").json()}
    url = f"{API}/services/{e.s}/revisions"
    live = http_client.get(url, headers=e.h[RoleCode.SUPER_ADMIN]).json()["live"]
    assert live["readiness"] == "training" and live["tools"] == ["Simulador"]
    assert live["training_goal"] == data["training_goal"]
    assert set(live["offer_details"]) == {"kind", "components", "valid_from", "valid_until", "private_repositories"}
    assert _guardar(http_client, e, offer_details=live["offer_details"], active=True).status_code == 422
    data["readiness"] = "available"
    _publicar(http_client, e, **data, active=True, is_public=True)
    row = next(item for item in http_client.get(API + "/services/").json() if item["id"] == e.s)
    assert row["tools"] is None and row["training_goal"] is None and row["readiness"] is None
