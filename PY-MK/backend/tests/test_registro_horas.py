"""Registro de horas en tareas y órdenes de trabajo (D-43)."""

from __future__ import annotations

import json
from datetime import timedelta

import pytest
from sqlalchemy import func, select

from app.db.models.audit_log import AuditLog
from app.db.models.enums import RoleCode
from app.db.models.project import Project
from app.db.models.project_task import ProjectTask
from app.db.models.time_entry import TimeEntry
from app.db.models.work_order_project import WorkOrderProject
from app.modules.time_entries.service import hoy_lima
from tests.conftest import API
from tests.work_orders_util import Caso, usuario

pytestmark = pytest.mark.usefixtures("seed_data")


@pytest.fixture
def c(db, http_client):
    caso = Caso(db, http_client)
    caso.proyecto = Project(organization_id=caso.org, client_id=caso.cliente.id, name="Red de sede")
    db.add(caso.proyecto)
    db.flush()
    caso.tarea = ProjectTask(organization_id=caso.org, project_id=caso.proyecto.id,
                             assigned_user_id=caso.tec_u.id, title="Configurar VLAN")
    caso.ajena = ProjectTask(organization_id=caso.org, project_id=caso.proyecto.id,
                             assigned_user_id=caso.tec2_u.id, title="Tarea de otra persona")
    db.add_all([caso.tarea, caso.ajena])
    db.commit()
    return caso


def _anotar(c, quien, **cuerpo):
    base = {"work_date": hoy_lima().isoformat(), "minutes": 90}
    return c.h.post(f"{API}/time-entries", json={**base, **cuerpo}, headers=quien)


def _cuantas(db, org) -> int:
    db.expire_all()
    return db.scalar(select(func.count()).select_from(TimeEntry).where(TimeEntry.organization_id == org))


def _auditoria(db, org, accion):
    return [json.loads(m) for m in db.scalars(select(AuditLog.metadata_json).where(
        AuditLog.organization_id == org, AuditLog.action == accion).order_by(AuditLog.id))]


def test_el_colaborador_anota_en_su_tarea_y_queda_en_sus_horas_y_la_auditoria(db, c):
    r = _anotar(c, c.tec, task_id=c.tarea.id, note="  Pruebas de enlace  ")
    assert r.status_code == 201, r.text
    cuerpo = r.json()
    assert cuerpo["minutes"] == 90 and cuerpo["project_id"] == c.proyecto.id
    assert cuerpo["item_label"] == f"Tarea #{c.tarea.id} · Configurar VLAN"
    assert cuerpo["note"] == "Pruebas de enlace"
    mias = c.get(f"/time-entries/mine?task_id={c.tarea.id}", c.tec).json()
    assert [m["id"] for m in mias] == [cuerpo["id"]]
    assert _auditoria(db, c.org, "time_entry.created") == [
        {"work_date": hoy_lima().isoformat(), "minutes": 90, "has_note": True, "task_id": c.tarea.id,
         "work_order_id": None}]
    # Otro colaborador no ve horas ajenas en «mis horas».
    assert c.get("/time-entries/mine", c.tec2).json() == []


def test_solo_en_lo_asignado_y_lo_ajeno_responde_404_sin_guardar_nada(db, c):
    assert _anotar(c, c.tec, task_id=c.ajena.id).status_code == 404
    oid = c.orden()  # sin asignar
    assert _anotar(c, c.tec, work_order_id=oid).status_code == 404
    assert _anotar(c, c.tec, task_id=999_999).status_code == 404
    assert _cuantas(db, c.org) == 0
    # El admin anota sus propias horas en cualquier tarea u orden que ve.
    assert _anotar(c, c.admin, task_id=c.ajena.id).status_code == 201
    assert _anotar(c, c.admin, work_order_id=oid).status_code == 201


def test_cliente_y_aliado_no_tienen_acceso_a_las_horas_internas(db, c):
    _, aliado = usuario(db, c.h, c.org, RoleCode.PARTNER)
    entrada = _anotar(c, c.tec, task_id=c.tarea.id).json()["id"]
    for quien in (c.cli, aliado):
        assert _anotar(c, quien, task_id=c.tarea.id).status_code == 403
        assert c.get("/time-entries/mine", quien).status_code == 403
        assert c.get(f"/time-entries/summary?project_id={c.proyecto.id}", quien).status_code == 403
        assert c.h.put(f"{API}/time-entries/{entrada}", json={"minutes": 30}, headers=quien).status_code == 403
        assert c.h.delete(f"{API}/time-entries/{entrada}", headers=quien).status_code == 403
    assert _cuantas(db, c.org) == 1


def test_otra_organizacion_no_ve_ni_toca_nada(db, c, http_client):
    otra = Caso(db, http_client)
    entrada = _anotar(c, c.tec, task_id=c.tarea.id).json()["id"]
    assert _anotar(otra, otra.admin, task_id=c.tarea.id).status_code == 404
    assert otra.h.put(f"{API}/time-entries/{entrada}", json={"minutes": 30}, headers=otra.admin).status_code == 404
    assert otra.h.delete(f"{API}/time-entries/{entrada}", headers=otra.admin).status_code == 404
    assert otra.get(f"/time-entries/summary?project_id={c.proyecto.id}", otra.admin).status_code == 404
    assert otra.get("/time-entries/summary", otra.admin).json() == []
    db.expire_all()
    assert db.get(TimeEntry, entrada).minutes == 90


@pytest.mark.parametrize("cuerpo", [
    {"minutes": 0}, {"minutes": -60}, {"minutes": 1441},
    {"work_date": (hoy_lima() + timedelta(days=1)).isoformat()},
    {"work_order_id": 1},  # junto con la tarea: una sola cosa
    {"note": "x" * 501},
])
def test_datos_no_validos_se_rechazan_sin_guardar(db, c, cuerpo):
    assert _anotar(c, c.tec, **{"task_id": c.tarea.id, **cuerpo}).status_code == 422
    assert _cuantas(db, c.org) == 0


def test_nunca_mas_de_24_horas_en_un_dia_ni_al_anotar_ni_al_corregir(db, c):
    ayer = (hoy_lima() - timedelta(days=1)).isoformat()
    assert _anotar(c, c.tec, task_id=c.tarea.id, work_date=ayer, minutes=20 * 60).status_code == 201
    r = _anotar(c, c.tec, task_id=c.tarea.id, work_date=ayer, minutes=5 * 60)
    assert r.status_code == 422 and "24 h" in r.json()["detail"] and "4 h 00 min" in r.json()["detail"]
    assert _cuantas(db, c.org) == 1
    # Justo 24 h sí se puede; otra persona tiene su propio día.
    assert _anotar(c, c.tec, task_id=c.tarea.id, work_date=ayer, minutes=4 * 60).status_code == 201
    assert _anotar(c, c.admin, task_id=c.tarea.id, work_date=ayer, minutes=60).status_code == 201
    # Corregir no puede pasarse ni moviendo horas a un día ya lleno.
    otra = _anotar(c, c.tec, task_id=c.tarea.id, minutes=60).json()["id"]
    r = c.h.put(f"{API}/time-entries/{otra}", json={"work_date": ayer}, headers=c.tec)
    assert r.status_code == 422
    db.expire_all()
    assert db.get(TimeEntry, otra).work_date == hoy_lima()


def test_cada_persona_corrige_solo_lo_suyo_y_la_correccion_deja_rastro(db, c):
    entrada = _anotar(c, c.tec, task_id=c.tarea.id).json()["id"]
    for quien in (c.tec2, c.admin):
        assert c.h.put(f"{API}/time-entries/{entrada}", json={"minutes": 30}, headers=quien).status_code == 404
        assert c.h.delete(f"{API}/time-entries/{entrada}", headers=quien).status_code == 404
    db.expire_all()
    assert db.get(TimeEntry, entrada).minutes == 90

    r = c.h.put(f"{API}/time-entries/{entrada}", json={"minutes": 120, "note": "Faltaba el traslado"}, headers=c.tec)
    assert r.status_code == 200 and r.json()["minutes"] == 120
    assert _auditoria(db, c.org, "time_entry.updated") == [{
        "before": {"work_date": hoy_lima().isoformat(), "minutes": 90, "has_note": False},
        "after": {"work_date": hoy_lima().isoformat(), "minutes": 120, "has_note": True},
    }]
    assert c.h.delete(f"{API}/time-entries/{entrada}", headers=c.tec).status_code == 200
    assert _cuantas(db, c.org) == 0
    assert _auditoria(db, c.org, "time_entry.deleted")[0]["minutes"] == 120


def test_horas_en_una_orden_toman_su_proyecto_si_abarca_uno_solo(db, c):
    oid = c.asignada()
    r = _anotar(c, c.tec, work_order_id=oid)
    assert r.status_code == 201 and r.json()["project_id"] is None
    assert r.json()["item_label"].startswith("Orden ")
    db.add(WorkOrderProject(organization_id=c.org, work_order_id=oid, project_id=c.proyecto.id))
    db.commit()
    assert _anotar(c, c.tec, work_order_id=oid).json()["project_id"] == c.proyecto.id


def test_el_admin_ve_el_total_por_persona_y_proyecto_y_el_colaborador_no(db, c):
    ayer = (hoy_lima() - timedelta(days=1)).isoformat()
    _anotar(c, c.tec, task_id=c.tarea.id, minutes=60)
    _anotar(c, c.tec, task_id=c.tarea.id, minutes=30, work_date=ayer)
    _anotar(c, c.admin, task_id=c.ajena.id, minutes=45)
    oid = c.asignada()
    _anotar(c, c.tec, work_order_id=oid, minutes=15)
    r = c.get("/time-entries/summary", c.admin)
    assert r.status_code == 200
    filas = {(f["user_id"], f["project_id"]): f["minutes"] for f in r.json()}
    assert filas == {(c.tec_u.id, c.proyecto.id): 90, (c.admin_u.id, c.proyecto.id): 45, (c.tec_u.id, None): 15}
    del_proyecto = c.get(f"/time-entries/summary?project_id={c.proyecto.id}&date_from={hoy_lima().isoformat()}",
                         c.admin).json()
    assert {(f["user_name"], f["project_name"], f["minutes"]) for f in del_proyecto} == {
        ("U collaborator", "Red de sede", 60), ("U admin", "Red de sede", 45)}
    assert c.get("/time-entries/summary", c.tec).status_code == 403


def test_un_admin_de_una_linea_no_ve_ni_anota_horas_de_proyectos_de_otra(db, c):
    from app.db.models.business_line import BusinessLine, UserLine

    entrada = _anotar(c, c.tec, task_id=c.tarea.id).json()["id"]
    sec, dev = (BusinessLine(organization_id=c.org, code=f"{n}-{c.org}", name=n, family=n, is_active=True)
                for n in ("sec", "dev"))
    db.add_all([sec, dev])
    db.commit()
    c.proyecto.line_id = sec.id
    db.add(UserLine(user_id=c.admin_u.id, line_id=dev.id))
    db.commit()
    assert c.get("/time-entries/summary", c.admin).json() == []
    assert c.get(f"/time-entries/summary?project_id={c.proyecto.id}", c.admin).status_code == 404
    assert _anotar(c, c.admin, task_id=c.tarea.id).status_code == 404
    # El colaborador sigue viendo y corrigiendo lo suyo: a él no lo limita la línea.
    assert c.h.put(f"{API}/time-entries/{entrada}", json={"minutes": 60}, headers=c.tec).status_code == 200


def test_si_se_borra_la_tarea_sus_horas_siguen_a_la_vista_de_quien_ve_el_proyecto(db, c):
    from app.db.models.business_line import BusinessLine, UserLine

    entrada = _anotar(c, c.tec, task_id=c.tarea.id).json()["id"]
    sec, dev = (BusinessLine(organization_id=c.org, code=f"{n}-{c.org}", name=n, family=n, is_active=True)
                for n in ("sec", "dev"))
    db.add_all([sec, dev])
    db.flush()
    c.proyecto.line_id = dev.id
    db.add(UserLine(user_id=c.admin_u.id, line_id=dev.id))
    db.get(TimeEntry, entrada).task_id = None  # lo que hace la base al borrar la tarea
    db.commit()
    assert [f["minutes"] for f in c.get("/time-entries/summary", c.admin).json()] == [90]
    c.proyecto.line_id = sec.id
    db.commit()
    assert c.get("/time-entries/summary", c.admin).json() == []


def test_anotar_y_corregir_bloquean_a_la_persona_antes_de_sumar(db, c, monkeypatch):
    """SQLite ignora FOR UPDATE: se comprueba la orden que recibiría PostgreSQL y que va antes de la suma."""
    from sqlalchemy.dialects import postgresql
    from sqlalchemy.orm import Session

    ordenes = []
    original = Session.execute

    def espia(self, stmt, *a, **k):
        ordenes.append(str(stmt.compile(dialect=postgresql.dialect())))
        return original(self, stmt, *a, **k)

    suma = Session.scalar

    def espia_suma(self, stmt, *a, **k):
        ordenes.append(str(stmt.compile(dialect=postgresql.dialect())))
        return suma(self, stmt, *a, **k)

    monkeypatch.setattr(Session, "execute", espia)
    monkeypatch.setattr(Session, "scalar", espia_suma)

    def comprobar():
        bloqueo = next(i for i, s in enumerate(ordenes) if "FROM users" in s and "FOR NO KEY UPDATE" in s)
        assert bloqueo < next(i for i, s in enumerate(ordenes) if "sum(time_entries.minutes)" in s)
        ordenes.clear()

    r = _anotar(c, c.tec, task_id=c.tarea.id)
    assert r.status_code == 201, r.text
    comprobar()
    assert c.h.put(f"{API}/time-entries/{r.json()['id']}", json={"minutes": 30}, headers=c.tec).status_code == 200
    comprobar()
