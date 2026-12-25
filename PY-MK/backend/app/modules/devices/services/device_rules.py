"""Qué valores admite la ficha de un equipo y quién puede darlo de baja."""

from __future__ import annotations

from fastapi import HTTPException

from app.db.models.device import Device
from app.db.models.enums import RoleCode
from app.modules.alerts.services.refresh import INACTIVE

TIPOS = {
    "firewall": "Firewall", "switch": "Switch", "server": "Servidor", "endpoint": "Equipo de usuario",
    "router": "Router", "ap": "Punto de acceso", "camera": "Cámara", "other": "Otro",
}
ESTADOS = {
    "active": "Activo", "maintenance": "En mantenimiento", "pending_review": "Pendiente de revisión",
    "offline": "Fuera de línea", "decommissioned": "Dado de baja", "retired": "Retirado", "inactive": "Inactivo",
    "unknown": "Desconocido", "healthy": "Operativo", "warning": "Con avisos",
}
CRITICIDADES = {"low": "Baja", "medium": "Media", "high": "Alta", "critical": "Crítica"}
CLASIFICACIONES = {
    "public": "Pública", "internal": "Interna", "confidential": "Confidencial", "restricted": "Restringida",
}

_OPCIONES = {
    "status": ("El estado", ESTADOS),
    "criticality": ("La criticidad", CRITICIDADES),
    "data_classification": ("La clasificación de datos", CLASIFICACIONES),
}
_TEXTOS = {
    "hostname": "El nombre del equipo", "vendor": "El fabricante", "model": "El modelo",
    "ip_address": "La dirección IP", "device_type": "El tipo", "asset_tag": "La etiqueta de activo",
    "serial_number": "El número de serie", "device_owner": "El propietario",
}


def comprobar_ficha(datos: dict, equipo: Device | None, rol: str) -> None:
    """422 con motivo si un cambio no vale; 403 si da de baja o reactiva quien no administra.

    Lo que ya estaba guardado no se vuelve a juzgar: los conectores escriben estados propios.
    """
    cambios = {c: v for c, v in datos.items() if equipo is None or v != getattr(equipo, c)}
    if "hostname" in cambios and not cambios["hostname"]:
        raise HTTPException(status_code=422, detail="Escribe el nombre del equipo.")
    if "status" in cambios and not cambios["status"]:
        raise HTTPException(status_code=422, detail="Elige el estado del equipo.")
    for campo, nombre in _TEXTOS.items():
        maximo = Device.__table__.c[campo].type.length
        if len(cambios.get(campo) or "") > maximo:
            raise HTTPException(status_code=422, detail=f"{nombre} admite hasta {maximo} caracteres.")
    for campo, (nombre, opciones) in _OPCIONES.items():
        if cambios.get(campo) and cambios[campo] not in opciones:
            raise HTTPException(status_code=422, detail=f"{nombre} no es una de las opciones.")
    baja = {cambios.get("status"), equipo.status if equipo and "status" in cambios else None} & set(INACTIVE)
    if baja and rol not in (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value):
        raise HTTPException(status_code=403, detail="Solo administración puede dar de baja o reactivar un equipo.")
