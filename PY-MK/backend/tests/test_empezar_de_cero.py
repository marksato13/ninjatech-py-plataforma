"""Empezar de cero: ensayo en solo lectura, código obligatorio y catálogos intactos."""

from __future__ import annotations

import re

import pytest
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.orm import sessionmaker

from app.db import empezar_de_cero as m
from app.db.base import Base
from app.db.models.audit_log import AuditLog
from app.db.models.client import Client
from app.db.models.enums import RoleCode, UserStatus
from app.db.models.nav_visibility import NavVisibility
from app.db.models.organization import Organization
from app.db.models.project import Project
from app.db.models.role import Role
from app.db.models.service import Service
from app.db.models.user import User

YO = "dueno@ninjasec.local"


@pytest.fixture
def S(tmp_path, monkeypatch):
    """Base propia: esta prueba vacía tablas."""
    motor = create_engine(f"sqlite:///{tmp_path / 'cero.db'}")

    @event.listens_for(motor, "connect")
    def _fk(con, _):
        con.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(motor)
    s = sessionmaker(bind=motor)
    monkeypatch.setattr(m, "SessionLocal", s)
    with s() as db:
        o = Organization(name="Org", slug="org")
        db.add(o)
        db.flush()
        us = []
        for rol, email in ((RoleCode.SUPER_ADMIN, YO), (RoleCode.ADMIN, "otro@ninjasec.local")):
            r = Role(code=rol.value, name=rol.value)
            db.add(r)
            db.flush()
            us.append(User(organization_id=o.id, role_id=r.id, role_code=rol, full_name=email.split("@")[0], email=email,
                           password_hash="x", status=UserStatus.ACTIVE, is_active=True))
        c = Client(organization_id=o.id, company_name="Empresa de prueba")
        db.add_all([*us, c, Service(organization_id=o.id, title="Servicio", slug="servicio")])
        db.flush()
        db.add_all([
            Project(organization_id=o.id, client_id=c.id, name="Proyecto de prueba"),
            AuditLog(organization_id=o.id, user_id=us[1].id, action="x", entity_type="y"),
            *[NavVisibility(organization_id=o.id, surface="staff", item_key=f"/{u.email}", audience="admin", visible=False,
                            updated_by_user_id=u.id) for u in us],
        ])
        db.commit()
    return s


def _n(S, modelo):
    with S() as db:
        return db.scalar(select(func.count()).select_from(modelo))


def _ensayo(capsys, correo=YO):
    assert m.main(["--correo", correo]) == 0
    salida = capsys.readouterr().out
    return salida, re.search(r"--confirmar (\w+)", salida).group(1)


def test_toda_tabla_esta_clasificada():
    assert m.SE_CONSERVAN | m.SE_VACIAN == set(Base.metadata.tables)
    assert not m.SE_CONSERVAN & m.SE_VACIAN
    assert {"password_links", "account_recovery", "service_providers"} <= m.SE_VACIAN
    assert {"estimates", "estimate_items", "estimate_hours", "estimate_batches", "rate_cards"} <= m.SE_VACIAN
    assert "service_required_skills" in m.SE_CONSERVAN


def test_nada_que_se_conserva_depende_de_lo_que_se_vacia():
    for nombre in m.SE_CONSERVAN:
        for fk in Base.metadata.tables[nombre].foreign_keys:
            assert fk.column.table.name in m.SE_CONSERVAN, (nombre, fk.parent.name)
            if fk.column.table.name == "users":
                assert fk.parent.nullable, (nombre, fk.parent.name)


def test_el_ensayo_enseña_y_no_toca(S, capsys):
    salida, _ = _ensayo(capsys)
    for x in ("Empresa de prueba", "Proyecto de prueba", "otro@ninjasec.local", "audit_logs"):
        assert x in salida
    assert (_n(S, User), _n(S, Client), _n(S, Project), _n(S, AuditLog)) == (2, 1, 1, 1)


def test_con_el_codigo_vacia_y_conserva(S, capsys):
    _, c = _ensayo(capsys)
    assert m.main(["--correo", YO, "--confirmar", c]) == 0
    assert (_n(S, Client), _n(S, Project), _n(S, AuditLog)) == (0, 0, 0)
    assert (_n(S, Service), _n(S, Organization), _n(S, Role)) == (1, 1, 2)
    with S() as db:
        yo = db.scalars(select(User)).one()
        assert yo.email == YO and yo.password_hash == "x"
        assert {x.item_key: x.updated_by_user_id for x in db.scalars(select(NavVisibility))} == {
            f"/{YO}": yo.id, "/otro@ninjasec.local": None}


@pytest.mark.parametrize("que", ["codigo", "cliente", "auditoria"])
def test_codigo_equivocado_o_datos_cambiados_no_borra(S, capsys, que):
    _, c = _ensayo(capsys)
    with S() as db:
        o = db.scalar(select(Organization.id))
        if que == "cliente":
            db.add(Client(organization_id=o, company_name="Nuevo"))
        if que == "auditoria":
            # Mismo número de filas, pero otra: se va una y entra otra.
            viejo = db.scalars(select(AuditLog)).one()
            db.add(AuditLog(id=viejo.id + 1, organization_id=o, action="z", entity_type="y"))
            db.delete(viejo)
        db.commit()
    antes = _n(S, Client)
    assert m.main(["--correo", YO, "--confirmar", "00000000" if que == "codigo" else c]) == 3
    assert (_n(S, User), _n(S, Client), _n(S, AuditLog)) == (2, antes, 1)


@pytest.mark.parametrize("correo", ["otro@ninjasec.local", "nadie@ninjasec.local"])
def test_solo_se_queda_un_super_admin(S, correo):
    assert m.main(["--correo", correo, "--confirmar", "x"]) == 2


@pytest.mark.parametrize("cambio", [{"is_active": False}, {"status": UserStatus.INACTIVE}])
def test_super_admin_inactivo_no_vale(S, cambio):
    with S() as db:
        u = db.scalar(select(User).where(User.email == YO))
        for k, v in cambio.items():
            setattr(u, k, v)
        db.commit()
    assert m.main(["--correo", YO]) == 2


def test_con_dos_organizaciones_aborta(S):
    with S() as db:
        db.add(Organization(name="Dos", slug="dos"))
        db.commit()
    assert m.main(["--correo", YO]) == 2
