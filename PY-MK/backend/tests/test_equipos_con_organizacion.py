"""`devices.organization_id` (#108): de dónde sale y que ninguna vista la cruza."""

from __future__ import annotations

import importlib
from types import SimpleNamespace

import pytest
import sqlalchemy as sa

from app.db.models.business_line import BusinessLine, ClientLine, UserLine
from app.db.models.catalog_device import CatalogDevice
from app.db.models.device import Device
from app.db.models.enums import RoleCode, UserStatus
from app.db.models.integration import Integration
from app.db.models.organization import Organization
from app.db.models.role import Role
from app.db.models.user import User
from app.modules.collection.services.collection_service import CollectionService
from app.modules.device_catalog.services.device_catalog_service import _instance_count
from tests.conftest import API
from tests.test_fuga_multitenant_equipos_hallazgos import _auth, _org_con_datos, ajena, propia  # noqa: F401
from tests.work_orders_util import usuario

def _cruzado(db, hostname, org, **enlaces):
    """Como lo dejaría algo que no pasa por el ORM."""
    ident = db.execute(sa.insert(Device.__table__).values(
        hostname=hostname, organization_id=org, status="up", criticality="low", **enlaces)).inserted_primary_key[0]
    db.commit()
    return db.get(Device, ident)


MIGRACION = importlib.import_module("app.db.migrations.versions.20261215_06_equipos_con_organizacion")


def test_se_toma_de_la_integracion_y_de_la_sede(db, ajena):  # noqa: F811
    assert ajena["equipo"].organization_id == ajena["org"].id
    por_sede = Device(hostname="solo-sede", site_id=ajena["sede"].id)
    db.add(por_sede)
    db.commit()
    assert por_sede.organization_id == ajena["org"].id


def test_un_equipo_sin_enlaces_nace_en_la_organizacion_de_quien_lo_crea(http_client, admin_token, db, seed_data):
    r = http_client.post(f"{API}/devices/", json={"hostname": "suelto-108"}, headers=_auth(admin_token))
    assert r.status_code in (200, 201), r.text
    ident = r.json()["id"]
    assert db.get(Device, ident).organization_id == seed_data["org"].id
    lista = http_client.get(f"{API}/devices/", headers=_auth(admin_token)).json()
    assert ident in [d["id"] for d in lista]


def test_quien_crea_no_elige_la_organizacion(http_client, admin_token, db, ajena, seed_data):  # noqa: F811
    r = http_client.post(f"{API}/devices/", json={"hostname": "elegida-108", "organization_id": ajena["org"].id},
                         headers=_auth(admin_token))
    assert r.status_code in (200, 201, 422)
    if r.status_code != 422:
        assert db.get(Device, r.json()["id"]).organization_id == seed_data["org"].id


def test_un_equipo_ajeno_colgado_de_una_sede_propia_no_se_ve(http_client, admin_token, db, propia, ajena):  # noqa: F811
    """Aunque un enlace quede mal, manda la organización del equipo."""
    intruso = _cruzado(db, "intruso-108", ajena["org"].id, site_id=propia["sede"].id)
    assert http_client.get(f"{API}/devices/{intruso.id}", headers=_auth(admin_token)).status_code == 404
    lista = http_client.get(f"{API}/devices/", headers=_auth(admin_token)).json()
    assert intruso.id not in [d["id"] for d in lista]
    r = http_client.patch(f"{API}/devices/{intruso.id}", json={"hostname": "x"}, headers=_auth(admin_token))
    assert r.status_code == 404


def test_no_se_guarda_un_equipo_entre_dos_organizaciones(db, propia, ajena):  # noqa: F811
    db.add(Device(hostname="cruzado-108", site_id=propia["sede"].id, organization_id=ajena["org"].id))
    with pytest.raises(ValueError, match="misma organización"):
        db.flush()
    db.rollback()
    equipo = db.get(Device, propia["equipo"].id)
    equipo.site_id = ajena["sede"].id
    with pytest.raises(ValueError, match="misma organización"):
        db.flush()
    db.rollback()


def test_la_recoleccion_no_toca_un_equipo_ajeno(db, propia, ajena):  # noqa: F811
    ident = _cruzado(db, "fw-108", ajena["org"].id, integration_id=propia["integracion"].id).id
    integracion = db.get(Integration, propia["integracion"].id)
    CollectionService(db).register_collection_result(integracion, {"devices": [{"hostname": "fw-108", "vendor": "X", "status": "up"}]})
    db.commit()
    db.expire_all()
    assert db.get(Device, ident).vendor is None
    orgs = db.scalars(sa.select(Device.organization_id).where(Device.hostname == "fw-108", Device.vendor == "X")).all()
    assert orgs == [propia["org"].id]


def test_el_responsable_es_de_la_organizacion(http_client, admin_token, db, propia, ajena):  # noqa: F811
    rol = db.scalar(sa.select(Role).where(Role.code == RoleCode.COLLABORATOR.value))
    otro = User(organization_id=ajena["org"].id, role_id=rol.id, role_code=RoleCode.COLLABORATOR, full_name="Ajeno 108",
                email=f"a108-{ajena['org'].id}@example.com", password_hash="x", status=UserStatus.ACTIVE, is_active=True)
    db.add(otro)
    db.commit()
    ident, cliente = propia["equipo"].id, propia["sede"].client_id
    cuerpo = {"responsible_user_id": otro.id}
    h = _auth(admin_token)
    assert http_client.patch(f"{API}/devices/{ident}", json=cuerpo, headers=h).status_code == 404
    assert http_client.post(f"{API}/devices/", json={"hostname": "r-108", **cuerpo}, headers=h).status_code == 404
    db.execute(sa.update(Device).where(Device.id == ident).values(**cuerpo))
    db.commit()
    r = http_client.get(f"{API}/devices/topology", params={"client_id": cliente}, headers=h)
    nodo = next(n for n in r.json()["nodes"] if n["id"] == ident)
    assert nodo["responsible_user_id"] is None and nodo["responsible_user_name"] is None


def test_quitar_un_enlace_de_un_equipo_mal_enlazado_da_422(http_client, admin_token, db, propia, ajena):  # noqa: F811
    ident = _cruzado(db, "viejo-108", propia["org"].id, site_id=propia["sede"].id,
                     integration_id=ajena["integracion"].id).id
    h = _auth(admin_token)
    assert http_client.patch(f"{API}/devices/{ident}", json={"site_id": None}, headers=h).status_code == 422
    assert http_client.patch(f"{API}/devices/{ident}", json={"integration_id": None}, headers=h).status_code == 200


def test_un_admin_de_una_linea_no_guarda_lo_que_no_veria(http_client, db, seed_data):
    org = Organization(name="Líneas 108", slug="lineas-108")
    db.add(org)
    db.flush()
    sec, dev = (BusinessLine(organization_id=org.id, code=f"{n}-108", name=n, family=n, is_active=True)
                for n in ("sec", "dev"))
    db.add_all([sec, dev])
    db.flush()
    datos = _org_con_datos(db, "Lineas", org=org)
    db.add(ClientLine(client_id=datos["sede"].client_id, line_id=sec.id))
    u, h = usuario(db, http_client, org.id, RoleCode.ADMIN)
    db.add(UserLine(user_id=u.id, line_id=sec.id))
    db.commit()
    ident, sede = datos["equipo"].id, datos["sede"].id
    assert http_client.post(f"{API}/devices/", json={"hostname": "suelto"}, headers=h).status_code == 422
    r = http_client.post(f"{API}/devices/", json={"hostname": "con-sede", "site_id": sede}, headers=h)
    assert r.status_code in (200, 201), r.text
    r = http_client.patch(f"{API}/devices/{ident}", json={"site_id": None, "integration_id": None}, headers=h)
    assert r.status_code == 422
    fila = db.execute(sa.select(Device.__table__.c.site_id).where(Device.__table__.c.id == ident)).scalar()
    assert fila == sede


def test_el_catalogo_cuenta_solo_lo_que_ve_el_colaborador(db, seed_data, propia):  # noqa: F811
    model = CatalogDevice(slug="modelo-alcance-108", brand="Marca108", model="M1", category="switch")
    db.add(model)
    db.flush()
    db.add(Device(hostname="cat-108", vendor="Marca108", model="M1", organization_id=propia["org"].id))
    db.commit()
    quien = {r: SimpleNamespace(id=seed_data[k].id, organization_id=propia["org"].id, role=r)
             for r, k in (("admin", "admin"), ("collaborator", "collab"))}
    assert _instance_count(db, quien["admin"], model.id) == 1
    assert _instance_count(db, quien["collaborator"], model.id) == 0


def test_un_equipo_no_enlaza_dos_clientes(http_client, admin_token, db, propia):  # noqa: F811
    otro = _org_con_datos(db, "Segundo", org=db.get(Organization, propia["org"].id))
    cuerpo = {"integration_id": propia["integracion"].id, "site_id": otro["sede"].id}
    h = _auth(admin_token)
    assert http_client.post(f"{API}/devices/", json={"hostname": "dos-108", **cuerpo}, headers=h).status_code == 422
    assert http_client.patch(f"{API}/devices/{propia['equipo'].id}", json={"site_id": otro["sede"].id},
                             headers=h).status_code == 422


class _Op:
    """Lo mínimo de `alembic.op` que usa la migración, sobre SQLite."""

    def __init__(self, con):
        self.con, self.hechos = con, []

    def get_bind(self):
        return self.con

    def add_column(self, tabla, col):
        self.con.execute(sa.text(f"ALTER TABLE {tabla} ADD COLUMN {col.name} INTEGER"))

    def __getattr__(self, nombre):
        return lambda *a, **k: self.hechos.append(nombre)


@pytest.fixture
def vieja(monkeypatch):
    motor = sa.create_engine("sqlite://")
    with motor.connect() as con:
        for s in (
            "CREATE TABLE organizations (id INTEGER)", "CREATE TABLE clients (id INTEGER, organization_id INTEGER)",
            "CREATE TABLE client_sites (id INTEGER, client_id INTEGER)",
            "CREATE TABLE integrations (id INTEGER, organization_id INTEGER)",
            "CREATE TABLE devices (id INTEGER, integration_id INTEGER, site_id INTEGER)",
            "INSERT INTO organizations VALUES (1), (2)", "INSERT INTO clients VALUES (10, 1), (20, 2)",
            "INSERT INTO client_sites VALUES (100, 10), (200, 20)", "INSERT INTO integrations VALUES (1000, 1), (2000, 2)",
        ):
            con.execute(sa.text(s))
        op = _Op(con)
        monkeypatch.setattr(MIGRACION, "op", op)
        yield con, op


def _org(con):
    return dict(con.execute(sa.text("SELECT id, organization_id FROM devices")).all())


def test_la_migracion_rellena_desde_los_enlaces(vieja):
    con, op = vieja
    con.execute(sa.text("INSERT INTO devices VALUES (1, 1000, NULL), (2, NULL, 200), (3, 2000, 200)"))
    MIGRACION.upgrade()
    assert _org(con) == {1: 1, 2: 2, 3: 2}
    assert op.hechos == ["alter_column", "create_foreign_key", "create_index"]


def test_la_migracion_asigna_los_sueltos_si_solo_hay_una_organizacion(vieja):
    con, _ = vieja
    con.execute(sa.text("DELETE FROM organizations WHERE id = 2"))
    con.execute(sa.text("INSERT INTO devices VALUES (4, NULL, NULL)"))
    MIGRACION.upgrade()
    assert _org(con) == {4: 1}


def test_la_migracion_se_detiene_si_un_equipo_cruza_organizaciones(vieja):
    con, op = vieja
    con.execute(sa.text("INSERT INTO devices VALUES (7, 1000, 200)"))
    with pytest.raises(RuntimeError, match=r"\[7\]"):
        MIGRACION.upgrade()
    assert op.hechos == []


def test_la_migracion_no_adivina_si_hay_varias_organizaciones(vieja):
    con, op = vieja
    con.execute(sa.text("INSERT INTO devices VALUES (8, NULL, NULL)"))
    with pytest.raises(RuntimeError, match=r"\[8\]"):
        MIGRACION.upgrade()
    assert op.hechos == []
