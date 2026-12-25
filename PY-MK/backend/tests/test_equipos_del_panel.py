"""Alta, edición, baja y exportación de equipos desde el panel."""

from __future__ import annotations

import io
from datetime import date
from uuid import uuid4

import openpyxl
import pytest

from app.db.models.client import Client
from app.db.models.client_site import ClientSite
from app.db.models.device import Device
from app.db.models.enums import RoleCode
from app.db.models.organization import Organization
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from tests.conftest import API
from tests.work_orders_util import usuario


@pytest.fixture
def caso(db, http_client, seed_data):
    marca = uuid4().hex[:8]
    org = Organization(name=f"Equipos {marca}", slug=f"equipos-{marca}")
    db.add(org)
    db.flush()
    propio, ajeno = (Client(organization_id=org.id, company_name=f"{n} {marca}") for n in ("Propio", "Otro"))
    db.add_all([propio, ajeno])
    db.flush()
    sede, otra = ClientSite(client_id=propio.id, name="Central"), ClientSite(client_id=ajeno.id, name="Norte")
    db.add_all([sede, otra])
    db.flush()
    admin, h_admin = usuario(db, http_client, org.id, RoleCode.ADMIN)
    colab, h_colab = usuario(db, http_client, org.id, RoleCode.COLLABORATOR)
    proyecto = Project(organization_id=org.id, client_id=propio.id, name=f"Proyecto {marca}")
    db.add(proyecto)
    db.flush()
    db.add(ProjectMember(project_id=proyecto.id, user_id=colab.id))
    equipo = Device(organization_id=org.id, site_id=sede.id, hostname="sw-01", status="active")
    db.add(equipo)
    db.commit()
    return {"org": org.id, "cliente": propio.id, "sede": sede.id, "otra": otra.id, "equipo": equipo.id,
            "admin": h_admin, "colab": h_colab}


def _crear(http, caso, quien="admin", **cuerpo):
    return http.post(f"{API}/devices/", json={"hostname": "nuevo", "status": "active", **cuerpo}, headers=caso[quien])


def _editar(http, caso, quien="admin", **cuerpo):
    return http.patch(f"{API}/devices/{caso['equipo']}", json=cuerpo, headers=caso[quien])


def test_un_equipo_con_sede_llega_al_inventario_del_cliente(http_client, caso):
    r = _crear(http_client, caso, site_id=caso["sede"])
    assert r.status_code == 201, r.text
    lista = http_client.get(f"{API}/devices/", params={"client_id": caso["cliente"]}, headers=caso["admin"]).json()
    assert r.json()["id"] in [d["id"] for d in lista]


def test_un_colaborador_no_crea_un_equipo_que_no_veria(http_client, caso):
    r = _crear(http_client, caso, "colab")
    assert r.status_code == 422 and "sede" in r.json()["detail"]
    assert _crear(http_client, caso, "colab", site_id=caso["otra"]).status_code == 404
    assert _crear(http_client, caso, "colab", site_id=caso["sede"]).status_code == 201


def test_un_colaborador_no_deja_suelto_un_equipo(http_client, db, caso):
    assert _editar(http_client, caso, "colab", site_id=None).status_code == 422
    db.expire_all()
    assert db.get(Device, caso["equipo"]).site_id == caso["sede"]


@pytest.mark.parametrize("cuerpo", [
    {"hostname": ""}, {"hostname": "   "}, {"hostname": "x" * 151}, {"vendor": "x" * 81}, {"model": "x" * 81},
    {"ip_address": "1" * 65}, {"asset_tag": "x" * 101}, {"serial_number": "x" * 101}, {"device_owner": "x" * 161},
    {"criticality": "altisima"}, {"data_classification": "secreta"}, {"status": "inventado"},
])
def test_lo_que_no_vale_se_explica_y_no_se_guarda(http_client, caso, cuerpo):
    for r in (_crear(http_client, caso, **{"site_id": caso["sede"], **cuerpo}), _editar(http_client, caso, **cuerpo)):
        assert r.status_code == 422, r.text
        assert isinstance(r.json()["detail"], str)


@pytest.mark.parametrize("campo", ["hostname", "status"])
def test_un_campo_obligatorio_no_se_vacia(http_client, caso, campo):
    r = _editar(http_client, caso, **{campo: None})
    assert r.status_code == 422 and isinstance(r.json()["detail"], str)


def test_un_valor_antiguo_no_impide_editar_lo_demas(http_client, db, caso):
    equipo = db.get(Device, caso["equipo"])
    equipo.status, equipo.criticality = "up", "Alta"
    db.commit()
    r = _editar(http_client, caso, status="up", criticality="Alta", vendor="Cisco")
    assert r.status_code == 200, r.text
    assert r.json()["vendor"] == "Cisco"


@pytest.mark.parametrize("baja", ["retired", "decommissioned", "inactive"])
def test_dar_de_baja_o_reactivar_es_de_administracion(http_client, db, caso, baja):
    r = _editar(http_client, caso, "colab", status=baja)
    assert r.status_code == 403, r.text
    assert _crear(http_client, caso, "colab", site_id=caso["sede"], status=baja).status_code == 403
    db.expire_all()
    db.get(Device, caso["equipo"]).status = baja
    db.commit()
    assert _editar(http_client, caso, "colab", status="active").status_code == 403
    assert _editar(http_client, caso, "colab", status=baja, vendor="Cisco").status_code == 200
    assert _editar(http_client, caso, status="active").status_code == 200


def test_un_equipo_dado_de_baja_no_avisa_de_la_garantia(http_client, db, caso):
    equipo = db.get(Device, caso["equipo"])
    equipo.warranty_expires_at = date(2020, 1, 1)
    db.commit()

    def avisos():
        r = http_client.get(f"{API}/alerts/active", headers=caso["admin"])
        return [a for a in r.json() if a["type"] == "warranty_expired" and a["entity_id"] == caso["equipo"]]

    assert avisos()
    assert _editar(http_client, caso, status="decommissioned").status_code == 200
    assert not avisos()


def _hoja(http, caso, **filtros):
    r = http.get(f"{API}/devices/export-xlsx", params=filtros, headers=caso["admin"])
    assert r.status_code == 200, r.text
    filas = list(openpyxl.load_workbook(io.BytesIO(r.content)).active.iter_rows())
    titulos = [c.value for c in filas[0]]
    return [dict(zip(titulos, fila, strict=True)) for fila in filas[1:]]


def test_el_excel_trae_cliente_sede_y_textos_en_castellano(http_client, db, caso):
    equipo = db.get(Device, caso["equipo"])
    equipo.device_type, equipo.criticality, equipo.data_classification = "switch", "high", "internal"
    equipo.status, equipo.warranty_expires_at = "pending_review", date(2027, 3, 9)
    db.commit()
    [fila] = _hoja(http_client, caso)
    assert fila["Cliente"].value.startswith("Propio") and fila["Sede"].value == "Central"
    assert (fila["Estado"].value, fila["Criticidad"].value, fila["Clasificación"].value) == (
        "Pendiente de revisión", "Alta", "Interna")
    assert fila["Garantía hasta"].value == "09/03/2027"


def test_el_excel_no_convierte_un_nombre_en_formula(http_client, db, caso):
    db.get(Device, caso["equipo"]).hostname = "=1+1"
    db.commit()
    [fila] = _hoja(http_client, caso)
    assert fila["Equipo"].data_type == "s" and fila["Equipo"].value == "=1+1"


def test_el_excel_respeta_los_filtros_de_la_pantalla(http_client, db, caso):
    db.add(Device(organization_id=caso["org"], site_id=caso["sede"], hostname="fw-01", status="offline",
                  device_type="firewall", criticality="critical"))
    db.commit()

    def nombres(**filtros):
        return [f["Equipo"].value for f in _hoja(http_client, caso, **filtros)]

    assert sorted(nombres()) == ["fw-01", "sw-01"]
    assert nombres(device_type="firewall") == nombres(criticality="critical") == ["fw-01"]
    assert nombres(device_status="active") == ["sw-01"]
    assert nombres(device_type="other") == ["sw-01"]
