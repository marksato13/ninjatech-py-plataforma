"""D-30: el cliente descarga en Excel su inventario, con los filtros que eligió.

La empresa la decide el servidor por la sesión: lo que mande la web no cambia de quién
son los equipos. El archivo trae lo mismo que la tabla del portal, ni una columna más.
"""

from __future__ import annotations

import io

import openpyxl
import pytest
from sqlalchemy import func, select

from app.db.models.audit_log import AuditLog
from app.db.models.client_site import ClientSite
from app.db.models.device import Device
from tests.conftest import API
from tests.work_orders_util import Caso

pytestmark = pytest.mark.usefixtures("seed_data")
URL = f"{API}/devices/mine/export-xlsx"
COLUMNAS = ["Nombre del equipo", "Tipo", "Marca", "Modelo", "Estado"]


def _equipo(db, org, sede, nombre, tipo, estado="active", **extra):
    d = Device(organization_id=org, site_id=sede.id, hostname=nombre, device_type=tipo, status=estado,
               ip_address="10.0.0.1", serial_number=f"SN-{nombre}", **extra)
    db.add(d)
    return d


@pytest.fixture
def c(db, http_client):
    caso = Caso(db, http_client)
    caso.sede2 = ClientSite(client_id=caso.cliente.id, name="Sede A2")
    db.add(caso.sede2)
    db.flush()
    _equipo(db, caso.org, caso.sede, "fw-a", "firewall", vendor="Fortinet", model="60F")
    _equipo(db, caso.org, caso.sede, "pc-a", "endpoint", "maintenance")
    _equipo(db, caso.org, caso.sede2, "srv-a2", "server")
    _equipo(db, caso.org, caso.sede_otra, "fw-b", "firewall")
    caso.ajena = Caso(db, http_client)
    _equipo(db, caso.ajena.org, caso.ajena.sede, "fw-z", "firewall")
    db.commit()
    return caso


def _hoja(r):
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    ws = openpyxl.load_workbook(io.BytesIO(r.content)).active
    filas = [list(f) for f in ws.iter_rows(values_only=True)]
    return filas[0], filas[1:]


def _nombres(filas):
    return sorted(f[0] for f in filas)


def test_solo_salen_los_equipos_de_su_empresa_aunque_la_web_pida_otra(c):
    cabecera, filas = _hoja(c.h.get(URL, headers=c.cli))
    assert cabecera == COLUMNAS
    assert _nombres(filas) == ["fw-a", "pc-a", "srv-a2"]
    # Un cliente_id o una sede de otra empresa no cambian nada: el servidor ignora el primero
    # y con el segundo no hay nada suyo que mostrar.
    _, filas = _hoja(c.h.get(URL, params={"client_id": c.otro.id}, headers=c.cli))
    assert _nombres(filas) == ["fw-a", "pc-a", "srv-a2"]
    _, filas = _hoja(c.h.get(URL, params={"site_id": c.sede_otra.id}, headers=c.cli))
    assert filas == []
    _, filas = _hoja(c.h.get(URL, params={"site_id": c.ajena.sede.id}, headers=c.cli))
    assert filas == []
    # El otro cliente de la misma organización solo ve lo suyo.
    _, filas = _hoja(c.h.get(URL, headers=c.cli_otro))
    assert _nombres(filas) == ["fw-b"]


def test_el_archivo_dice_lo_mismo_que_la_tabla_y_en_castellano(c):
    _, filas = _hoja(c.h.get(URL, headers=c.cli))
    por_nombre = {f[0]: f for f in filas}
    assert por_nombre["fw-a"] == ["fw-a", "Firewall", "Fortinet", "60F", "Activo"]
    assert por_nombre["pc-a"] == ["pc-a", "Equipo de usuario", None, None, "En mantenimiento"]
    assert por_nombre["srv-a2"][1:] == ["Servidor", None, None, "Activo"]
    # Ni IP ni número de serie, que la tabla del portal no muestra.
    contenido = str(filas)
    assert "10.0.0.1" not in contenido and "SN-" not in contenido
    # Los mismos equipos que la pantalla.
    pantalla = c.h.get(f"{API}/devices/", headers=c.cli).json()
    assert sorted(d["hostname"] for d in pantalla) == _nombres(filas)


@pytest.mark.parametrize(("filtros", "esperados"), [
    ({"device_status": "active"}, ["fw-a", "srv-a2"]),
    ({"tipo": "Firewall"}, ["fw-a"]),
    ({"tipo": "Equipo de usuario"}, ["pc-a"]),
    ({"device_status": "active", "tipo": "Servidor"}, ["srv-a2"]),
])
def test_respeta_los_filtros_elegidos(c, filtros, esperados):
    _, filas = _hoja(c.h.get(URL, params=filtros, headers=c.cli))
    assert _nombres(filas) == esperados


def test_respeta_la_sede_elegida(c):
    _, filas = _hoja(c.h.get(URL, params={"site_id": c.sede2.id}, headers=c.cli))
    assert _nombres(filas) == ["srv-a2"]


def test_es_solo_para_el_cliente_y_queda_en_la_auditoria(db, c):
    for quien in (c.admin, c.tec):
        assert c.h.get(URL, headers=quien).status_code == 403
    _hoja(c.h.get(URL, headers=c.cli))
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(AuditLog).where(
        AuditLog.organization_id == c.org, AuditLog.action == "device.client_export")) == 1


def test_un_nombre_que_parece_formula_queda_como_texto(db, c):
    _equipo(db, c.org, c.sede, "=HYPERLINK(\"x\")", "switch")
    db.commit()
    ws = openpyxl.load_workbook(io.BytesIO(c.h.get(URL, headers=c.cli).content)).active
    celdas = [fila[0] for fila in ws.iter_rows(min_row=2) if str(fila[0].value).startswith("=")]
    assert celdas and all(celda.data_type == "s" for celda in celdas)
