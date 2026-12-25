"""El super_admin apaga módulos a una persona y el servidor lo hace cumplir."""

from __future__ import annotations

import json
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.core.modulos import LIBRES, MODULOS, POR_ALERTA, POR_CODIGO, POR_TRAMO, SOLO_NOMBRE, modulo_de
from app.core.navegacion import opcion, opciones_de
from app.core.security import create_access_token
from app.db.models.audit_log import AuditLog
from app.db.models.client import Client
from app.db.models.enums import RoleCode, TicketPriority, UserStatus
from app.db.models.organization import Organization
from app.db.models.project import Project
from app.db.models.project_type import ProjectType
from app.db.models.role import Role
from app.db.models.service import Service
from app.db.models.support_ticket import SupportTicket
from app.db.models.user import User
from app.db.models.user_module_block import UserModuleBlock
from app.main import app
from app.modules.alerts.schemas import AlertItem
from tests.conftest import API

pytestmark = pytest.mark.usefixtures("seed_data")
SA, AD, CO, CL = RoleCode.SUPER_ADMIN, RoleCode.ADMIN, RoleCode.COLLABORATOR, RoleCode.CLIENT


def _escenario(db):
    x = uuid4().hex[:8]
    o = Organization(name=f"M {x}", slug=f"m-{x}")
    db.add(o)
    db.flush()
    u, h = {}, {}
    for rol in RoleCode:
        fila = db.query(Role).filter_by(code=rol.value).first()
        if fila is None:
            fila = Role(code=rol.value, name=rol.value)
            db.add(fila)
            db.flush()
        u[rol] = User(organization_id=o.id, role_id=fila.id, role_code=rol, full_name=f"N {rol.value}", password_hash="x",
                      job_title="cargo", email=f"m-{uuid4().hex[:10]}@ninjasec.local", status=UserStatus.ACTIVE, is_active=True)
        db.add(u[rol])
        db.flush()
        h[rol] = {"Authorization": f"Bearer {create_access_token(u[rol].email, extra={'role': rol.value})}"}
    s = Service(organization_id=o.id, title="Servicio", slug=f"s-{x}", price_label="S/ 99", summary="res", description="des")
    c = Client(organization_id=o.id, company_name="Empresa", sector="sec", notes="nota", tax_id="20123456789")
    t = ProjectType(organization_id=o.id, name=f"T{x}", slug=f"t-{x}")
    db.add_all([s, c, t])
    db.flush()
    p = Project(organization_id=o.id, client_id=c.id, service_id=s.id, project_type_id=t.id, name="Proyecto",
                description="desc", budget_label="S/ 5")
    db.add(p)
    db.commit()
    return SimpleNamespace(org=o.id, u={k: v.id for k, v in u.items()}, h=h, c=c.id, p=p.id, s=s.id)


@pytest.fixture
def e(db):
    return _escenario(db)


def _apagar(c, e, rol, *codigos, h=None, uid=None):
    return c.put(f"{API}/module-access/{uid or e.u[rol]}", json={"blocked": list(codigos)}, headers=h or e.h[SA])


# ------------------------------------------------------------------------- mapa


def _tramos():
    from fastapi.openapi.utils import get_openapi
    rutas = get_openapi(title="x", version="1", routes=app.routes)["paths"]
    return {r[len(API) + 1:].split("/")[0] for r in rutas if r.startswith(API + "/")}


def test_toda_ruta_esta_clasificada():
    tramos = _tramos()
    assert len(tramos) > 40
    assert tramos - POR_TRAMO.keys() - LIBRES == set()
    assert not POR_TRAMO.keys() & LIBRES
    assert sum(len(m.tramos) for m in MODULOS) == len(POR_TRAMO)


def test_todo_menu_tiene_modulo_o_queda_libre_a_proposito():
    con = {x for m in MODULOS for x in m.menus}
    assert all(opcion("staff", x) for x in con)
    assert {o.clave for o in opciones_de("staff")} - con == {
        "/dashboard", "/dashboard/panel-dev", "/dashboard/ninja-dev", "/dashboard/audit", "/dashboard/settings",
        # Sin API propia: enlaza a editores que ya comprueban su permiso (20-P-12).
        "/dashboard/contenidos"}
    assert all(m.roles for m in MODULOS)
    assert SOLO_NOMBRE <= POR_TRAMO.keys() and set(POR_ALERTA.values()) <= POR_CODIGO.keys()


@pytest.mark.parametrize(("metodo", "ruta", "modulo"), [
    ("GET", "clients/", None), ("GET", "clients", None), ("POST", "clients/", "clients"), ("GET", "clients/1", "clients"),
    ("GET", "clients/export-xlsx", "clients"), ("GET", "leads/", "leads"), ("GET", "projects/1/links", "projects"),
    ("GET", "services/requests", "services"), ("GET", "auth/me", None), ("GET", "client-contacts", "clients")])
def test_modulo_de(metodo, ruta, modulo):
    assert modulo_de(metodo, f"{API}/{ruta}") == modulo
    assert modulo_de(metodo, f"/otra/{ruta}") is None


# ------------------------------------------------------------------ cumplimiento


@pytest.mark.parametrize("modulo", [m.code for m in MODULOS])
def test_apagado_da_403_en_todas_sus_rutas(http_client, e, modulo):
    from fastapi.openapi.utils import get_openapi
    _apagar(http_client, e, AD, modulo)
    rutas = get_openapi(title="x", version="1", routes=app.routes)["paths"]
    n = 0
    for ruta, metodos in rutas.items():
        for metodo in metodos:
            real = ruta
            while "{" in real:
                i, j = real.index("{"), real.index("}")
                real = real[:i] + "1" + real[j + 1:]
            if modulo_de(metodo.upper(), real) != modulo:
                continue
            operacion = metodos[metodo]
            if not operacion.get("security"):
                continue  # pública
            r = http_client.request(metodo.upper(), real, json={}, headers=e.h[AD])
            assert r.status_code == 403 and "módulo" in r.text, (metodo, real, r.status_code, r.text[:80])
            n += 1
    assert n


def test_se_enciende_y_se_apaga(http_client, e):
    for _ in range(2):
        assert http_client.get(f"{API}/leads/", headers=e.h[AD]).status_code == 200
        _apagar(http_client, e, AD, "leads")
        r = http_client.get(f"{API}/leads/", headers=e.h[AD])
        assert r.status_code == 403 and "módulo" in r.text
        _apagar(http_client, e, AD)


def test_no_afecta_a_otras_personas_ni_a_otros_modulos(http_client, e):
    _apagar(http_client, e, AD, "leads")
    assert http_client.get(f"{API}/leads/", headers=e.h[SA]).status_code == 200
    assert http_client.get(f"{API}/solutions", headers=e.h[AD]).status_code == 200
    assert http_client.get(f"{API}/auth/me", headers=e.h[AD]).status_code == 200


def test_super_admin_y_cliente_no_se_apagan(db, http_client, e):
    for rol in (SA, CL):
        assert _apagar(http_client, e, rol, "clients").status_code == 422
        # Aunque hubiera una fila, no cuenta.
        db.add(UserModuleBlock(user_id=e.u[rol], module="projects"))
    db.commit()
    assert http_client.get(f"{API}/projects/{e.p}", headers=e.h[SA]).status_code == 200
    assert http_client.get(f"{API}/projects/{e.p}", headers=e.h[CL]).status_code == 404  # sin empresa, no por módulo
    assert http_client.get(f"{API}/projects/", headers=e.h[SA]).json()[0]["budget_label"] == "S/ 5"


def test_colaborador(http_client, e):
    assert http_client.get(f"{API}/support-tickets/", headers=e.h[CO]).status_code == 200
    _apagar(http_client, e, CO, "tickets")
    assert http_client.get(f"{API}/support-tickets/", headers=e.h[CO]).status_code == 403


def test_ruta_con_sesion_opcional_lo_trata_como_anonimo(db, http_client, e):
    db.add(Service(organization_id=e.org, title="Privado", slug=uuid4().hex, is_public=False))
    db.commit()
    assert any(x["title"] == "Privado" for x in http_client.get(f"{API}/services/", headers=e.h[AD]).json())
    _apagar(http_client, e, AD, "services")
    r = http_client.post(f"{API}/services/", headers=e.h[AD], json={"title": "Otro", "slug": uuid4().hex})
    assert r.status_code == 403


# ------------------------------------------------------------------- solo nombre


def test_listas_solo_con_el_nombre(http_client, e):
    antes = {t: http_client.get(f"{API}/{t}/", headers=e.h[AD]).json() for t in SOLO_NOMBRE}
    _apagar(http_client, e, AD, "clients", "projects", "users", "services")
    ver = {"clients": {"id", "organization_id", "company_name"}, "projects": {"id", "organization_id", "name"},
           "users": {"id", "full_name", "role_code", "is_active"}, "services": {"id", "title", "active", "is_public"}}
    assert set(ver) == SOLO_NOMBRE
    for t, campos in ver.items():
        ahora = http_client.get(f"{API}/{t}/", headers=e.h[AD]).json()
        assert [x["id"] for x in ahora] == [x["id"] for x in antes[t]] and ahora, t
        for a, d in zip(antes[t], ahora, strict=True):
            for k, v in d.items():
                assert v == a[k] if k in campos else v in (None, "", 0), (t, k, v)
        assert http_client.get(f"{API}/{t}/1", headers=e.h[AD]).status_code in (403, 404, 405)


def test_con_clientes_apagado_puede_crear_proyecto_para_un_cliente(http_client, e):
    _apagar(http_client, e, AD, "clients")
    assert http_client.get(f"{API}/clients/{e.c}", headers=e.h[AD]).status_code == 403
    assert http_client.put(f"{API}/clients/{e.c}", json={"notes": "x"}, headers=e.h[AD]).status_code == 403
    assert http_client.get(f"{API}/projects/{e.p}", headers=e.h[AD]).json()["client_id"] == e.c


# ------------------------------------------------------------------ menú y avisos


def test_el_menu_lo_oculta(http_client, e):
    m = http_client.get(f"{API}/navigation/me", headers=e.h[AD]).json()
    assert "/dashboard/leads" in m["staff"] and m["blocked"] == []
    _apagar(http_client, e, AD, "leads", "work-orders")
    m = http_client.get(f"{API}/navigation/me", headers=e.h[AD]).json()
    assert not {"/dashboard/leads", "/dashboard/work-orders"} & set(m["staff"]) and "/dashboard/clients" in m["staff"]
    assert set(m["blocked"]) == {"/dashboard/leads", "/dashboard/work-orders", "/dashboard/mis-ordenes"}


def test_las_alertas_no_ensenan_un_modulo_apagado(db, http_client, e, monkeypatch):
    import app.modules.alerts.services.active_alerts_service as alertas
    from app.core.time_utils import utcnow

    def una(*_a, **_k):
        return [AlertItem(type="ticket_overdue", severity="high", message="m", entity_type="support_ticket",
                          entity_id=1, created_at=utcnow())]

    monkeypatch.setattr(alertas, "_ticket_overdue_alerts", una)
    assert len(http_client.get(f"{API}/alerts/active", headers=e.h[AD]).json()) == 1
    _apagar(http_client, e, AD, "tickets")
    assert http_client.get(f"{API}/alerts/active", headers=e.h[AD]).json() == []


# ------------------------------------------------------------------------ gestión


def test_solo_super_admin(http_client, e):
    for rol in (AD, CO, CL):
        assert http_client.get(f"{API}/module-access", headers=e.h[rol]).status_code == 403
        assert _apagar(http_client, e, AD, "leads", h=e.h[rol]).status_code == 403
    assert http_client.get(f"{API}/module-access").status_code == 401


def test_leer(http_client, e):
    _apagar(http_client, e, AD, "leads", "clients")
    d = http_client.get(f"{API}/module-access", headers=e.h[SA]).json()
    assert {x["user_id"] for x in d["users"]} == {e.u[AD], e.u[CO]}
    assert next(x for x in d["users"] if x["user_id"] == e.u[AD])["blocked"] == ["clients", "leads"]
    assert next(x for x in d["modules"] if x["code"] == "leads") == {
        "code": "leads", "label": "Posibles clientes", "roles": ["admin"]}


def test_validaciones_y_otra_organizacion(db, http_client, e):
    otro = _escenario(db)
    assert _apagar(http_client, e, AD, "no-existe").status_code == 422
    assert _apagar(http_client, e, AD, "leads", uid=otro.u[AD]).status_code == 404
    assert _apagar(http_client, e, AD, "leads", uid=99999999).status_code == 404
    assert db.query(UserModuleBlock).filter(UserModuleBlock.user_id.in_([e.u[AD], otro.u[AD]])).count() == 0


def test_audita_solo_si_cambia(db, http_client, e):
    for _ in range(2):
        assert _apagar(http_client, e, AD, "leads", "leads").json()["blocked"] == ["leads"]
    log = db.query(AuditLog).filter_by(organization_id=e.org, action="user.modules_updated").one()
    assert json.loads(log.metadata_json) == {"before": [], "after": ["leads"],
                                             "levels": {"before": {"leads": None}, "after": {"leads": "none"}}}


def test_los_permisos_no_impiden_borrar_a_la_persona(db, http_client, e):
    _apagar(http_client, e, CO, "leads")
    assert http_client.delete(f"{API}/users/{e.u[CO]}", headers=e.h[SA]).status_code == 200
    assert db.query(UserModuleBlock).filter_by(user_id=e.u[CO]).count() == 0


def test_ticket_de_referencia_se_lee(db, http_client, e):
    db.add(SupportTicket(organization_id=e.org, client_id=e.c, title="x", description="y", priority=TicketPriority.LOW))
    db.commit()
    assert len(http_client.get(f"{API}/support-tickets/", headers=e.h[AD]).json()) == 1
    _apagar(http_client, e, AD, "clients")
    assert len(http_client.get(f"{API}/support-tickets/", headers=e.h[AD]).json()) == 1


@pytest.mark.parametrize("role", [AD, CO])
def test_audits_uses_existing_sgsi_permissions(http_client, e, role):
    path = "/dashboard/audits"

    def menu():
        response = http_client.get(f"{API}/navigation/me", headers=e.h[role])
        assert response.status_code == 200
        return response.json()

    assert path in menu()["staff"]
    _apagar(http_client, e, role, "sgsi")
    blocked = menu()
    assert {"/dashboard/sgsi", path} <= set(blocked["blocked"])
    assert path not in blocked["staff"]
    assert "/dashboard/risks" in blocked["staff"]

@pytest.mark.parametrize("role", [AD, CO])
def test_compliance_uses_existing_sgsi_permissions(http_client, e, role):
    path = "/dashboard/compliance"

    def menu():
        response = http_client.get(f"{API}/navigation/me", headers=e.h[role])
        assert response.status_code == 200
        return response.json()

    assert path in menu()["staff"]
    _apagar(http_client, e, role, "sgsi")
    blocked = menu()
    assert {"/dashboard/sgsi", path} <= set(blocked["blocked"])
    assert path not in blocked["staff"]
    assert "/dashboard/risks" in blocked["staff"]


@pytest.mark.parametrize("role", [AD, CO])
def test_architecture_uses_existing_sgsi_permissions(http_client, e, role):
    path = "/dashboard/architecture"

    def menu():
        response = http_client.get(f"{API}/navigation/me", headers=e.h[role])
        assert response.status_code == 200
        return response.json()

    # Nace fuera del menú, pero el permiso existe hasta que se apaga SGSI.
    assert path not in menu()["blocked"]
    _apagar(http_client, e, role, "sgsi")
    blocked = menu()
    assert {"/dashboard/sgsi", path} <= set(blocked["blocked"])
    assert path not in blocked["staff"]
    assert "/dashboard/risks" in blocked["staff"]
