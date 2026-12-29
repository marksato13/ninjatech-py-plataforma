"""Requisitos mínimos por perfil. La interfaz y la validación usan el mismo catálogo."""

from fastapi import HTTPException

from app.modules.work_orders.schemas.delivery import Content, Evidence, Requirement


def _item(code: str, label: str, guidance: str, responsible: str, mandatory: bool = False) -> Requirement:
    return Requirement(code=code, label=label, guidance=guidance, responsible=responsible, mandatory=mandatory)


_WEB = [
    _item("scope", "Alcance acordado", "Entregables, exclusiones y criterios de aceptación.", "Comercial", True),
    _item("install", "Manual de despliegue", "Versión, requisitos, instalación y comprobaciones.", "Desarrollo"),
    _item("qa", "Pruebas y evidencias", "Entorno, resultado esperado, resultado real y prueba de humo.", "Calidad", True),
    _item("rollback", "Reversión validada", "Cuándo volver, cómo recuperar y cómo verificar.", "Infraestructura", True),
    _item("handover", "Acta de entrega", "Versión, pruebas posteriores, pendientes y conformidad.", "Operaciones", True),
]
_MANAGED = _WEB + [
    _item("sad", "Arquitectura de la solución", "Componentes, topología, flujos y dependencias.", "Arquitectura"),
    _item("runbook", "Manual de operación", "Métricas, umbrales, recuperación y escalamiento.", "Operaciones"),
    _item("rfc", "Solicitud de cambio", "Impacto, riesgo, ventana y aprobaciones del cambio.", "Gestión de cambios", True),
]
_MATRIX = _item("network", "Matriz de comunicaciones", "Origen, destino, puerto, protocolo y vigencia.", "Seguridad", True)
SLA = _item("sla", "Acuerdo de servicio", "Horario, prioridades, plazos, exclusiones y medición.", "Soporte", True)
PROFILES = {
    "web": _WEB,
    "managed": _MANAGED,
    "cloud": _MANAGED + [
        _MATRIX,
        _item("account", "Cuenta y costos", "Titular, inventario, dependencias y límites de gasto.", "Infraestructura"),
        _item("recovery", "Monitoreo y recuperación", "Alertas, respaldos y restauración probada.", "Operaciones"),
    ],
    "ot": _MANAGED + [
        _MATRIX,
        _item("zones", "Segmentación TI/OT", "Validación de la zona de intercambio y la separación.", "Seguridad", True),
        _item("fat_sat", "Pruebas FAT/SAT", "Aceptación en fábrica y en sitio, según el alcance.", "Automatización"),
        _item("plant", "Autorización de planta", "Acta del responsable de planta con conformidad del cliente en el portal.", "Planta", True),
    ],
}


def requirements(data: Content) -> list[Requirement]:
    return PROFILES[data.profile] + ([SLA] if data.support else [])


def normalized(data: Content) -> Content:
    """No confiar en la lista de obligatorios ni en los títulos que envía el navegador."""
    rows = {row.code: row for row in data.evidence}
    if len(rows) != len(data.evidence):
        raise HTTPException(422, "Hay dos requisitos con el mismo código.")
    result = []
    for item in requirements(data):
        row = rows.pop(item.code, Evidence(code=item.code))
        if row.exception and item.mandatory:
            raise HTTPException(422, f"{item.label} requiere evidencia y no admite excepciones.")
        result.append(row.model_copy(update={"label": item.label}))
    for row in rows.values():
        if not row.code.startswith("extra-") or not row.label:
            raise HTTPException(422, "Revisa el nombre y el perfil de los requisitos adicionales.")
        result.append(row)
    if len(result) > 32:
        raise HTTPException(422, "Usa como máximo 32 requisitos.")
    return data.model_copy(update={"evidence": result})
