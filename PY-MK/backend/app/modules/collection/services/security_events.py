"""30-P1/P2: de la muestra de una consola a filas de `security_events`."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from ipaddress import ip_address

from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.time_utils import utcnow
from app.db.models.audit_log import AuditLog
from app.db.models.client_site import ClientSite
from app.db.models.collection_snapshot import CollectionSnapshot
from app.db.models.device import Device
from app.db.models.enums import FindingSeverity
from app.db.models.integration import Integration
from app.db.models.security_event import SecurityEvent

_SEVERIDADES = frozenset(s.value for s in FindingSeverity)


def _parte(evento: dict, clave: str) -> dict:
    valor = evento.get(clave)
    return valor if isinstance(valor, dict) else {}


def _texto(valor: object, largo: int) -> str | None:
    return str(valor).strip()[:largo] or None if valor is not None else None


def _ip(valor: object) -> str | None:
    try:
        return str(ip_address(str(valor).strip()))
    except ValueError:
        return None


def _cuando(valor: object, si_no: datetime) -> datetime:
    """En UTC y sin zona, como el resto de las tablas."""
    try:
        fecha = datetime.fromisoformat(str(valor))
        return fecha.astimezone(UTC).replace(tzinfo=None) if fecha.tzinfo else fecha
    except (ValueError, OverflowError):
        return si_no


def _equipos(db: Session, integration: Integration) -> list[tuple[int, str, str | None]]:
    """Los del cliente, por su consola o por su sede; sin cliente, solo los de la consola."""
    del_cliente = Device.integration_id == integration.id
    if integration.client_id is not None:
        del_cliente = or_(Integration.client_id == integration.client_id, ClientSite.client_id == integration.client_id)
    return list(db.execute(
        select(Device.id, Device.hostname, Device.ip_address)
        .outerjoin(Integration, Device.integration_id == Integration.id)
        .outerjoin(ClientSite, Device.site_id == ClientSite.id)
        .where(Device.organization_id == integration.organization_id, del_cliente)
    ))


def _relacionado(equipos, agente: str | None, ip: str | None) -> int | None:
    """El equipo que nombra el evento. Con dos candidatos no se elige ninguno: las IP privadas se repiten."""
    if agente:
        por_nombre = [e[0] for e in equipos if e[1].lower() == agente.lower()]
        if por_nombre:
            return por_nombre[0] if len(por_nombre) == 1 else None
    por_ip = [e[0] for e in equipos if ip and _ip(e[2]) == ip]
    return por_ip[0] if len(por_ip) == 1 else None


def registrar(db: Session, integration: Integration, snapshot: CollectionSnapshot, normalizado: str,
              simulado: bool) -> int:
    """Añade los eventos de una muestra. No hace commit. Devuelve cuántos."""
    try:
        contenido = json.loads(normalizado)
    except ValueError:
        return 0
    eventos = contenido.get("events") if isinstance(contenido, dict) else None
    eventos = [e for e in eventos if isinstance(e, dict)] if isinstance(eventos, list) else []
    if not eventos:
        return 0
    ahora = utcnow()
    equipos = _equipos(db, integration)
    for evento in eventos:
        extra = _parte(evento, "extra")
        severidad = str(_parte(evento, "event").get("severity") or "").lower()
        ip = _ip(_parte(evento, "source").get("ip"))
        db.add(SecurityEvent(
            organization_id=integration.organization_id,
            client_id=integration.client_id,
            integration_id=integration.id,
            snapshot_id=snapshot.id,
            device_id=_relacionado(equipos, _texto(extra.get("agent"), 150), ip),
            source_tool=integration.connector_type.lower(),
            category=_texto(_parte(evento, "event").get("category"), 60) or "other",
            # Una gravedad que no conocemos no se da por leve.
            severity=severidad if severidad in _SEVERIDADES else FindingSeverity.MEDIUM.value,
            source_ip=ip,
            rule_id=_texto(extra.get("rule_id"), 80),
            rule_name=_texto(_parte(evento, "rule").get("description"), 255) or "Sin descripción",
            extra=json.dumps(extra, ensure_ascii=False) if extra else None,
            is_simulated=simulado,
            occurred_at=_cuando(evento.get("@timestamp"), ahora),
            ingested_at=ahora,
        ))
    return len(eventos)


def depurar(db: Session, organization_id: int) -> int:
    """Borra los eventos que pasaron el plazo. La muestra original se queda. No hace commit."""
    if not settings.security_event_retention_days:
        return 0
    limite = utcnow() - timedelta(days=settings.security_event_retention_days)
    vencidos = (SecurityEvent.organization_id == organization_id, SecurityEvent.occurred_at < limite)
    # El plazo es de la organización: no depende de las líneas de quien recoge.
    todas = {"todas_las_lineas": True}
    cuantos = db.scalar(select(func.count(SecurityEvent.id)).where(*vencidos), execution_options=todas) or 0
    if cuantos:
        db.execute(delete(SecurityEvent).where(*vencidos),
                   execution_options={**todas, "synchronize_session": False})
        db.add(AuditLog(
            organization_id=organization_id, action="security_event.purged", entity_type="security_events",
            metadata_json=json.dumps({"count": cuantos, "retention_days": settings.security_event_retention_days}),
        ))
    return cuantos
