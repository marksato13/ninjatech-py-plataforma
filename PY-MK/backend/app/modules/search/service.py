"""Buscador general (D-41): clientes, proyectos, tickets, órdenes y cotizaciones.

Primero la seguridad de los resultados y después la velocidad. Para cada tipo:

1. El rol tiene que poder abrir ese tipo (como la ruta de su ficha).
2. La persona tiene que pasar el control de módulo de esa ficha, igual que si la
   abriera (`permite_ruta`): un módulo apagado no aporta nada.
3. Los candidatos salen del mismo listado que ya le muestra su pantalla, con su
   alcance por organización, cliente, asignación y línea. No hay otra consulta
   que pueda ver más.

La respuesta no lleva totales: como mucho `POR_TIPO` por tipo, sin decir cuántos
más hay, para que ni el número delate algo.
"""

from __future__ import annotations

import unicodedata
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from urllib.parse import quote as url_quote

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser
from app.common.modulos_persona import permite_ruta
from app.db.models.enums import RoleCode
from app.db.models.work_order import WorkRequest
from app.modules.clients.services import client_list_service
from app.modules.projects.services import project_service
from app.modules.search.schemas import SearchResult
from app.modules.support_tickets.services.ticket_service import TicketService
from app.modules.work_orders.services.work_order_service import WorkOrderService

POR_TIPO = 5
SA, AD, CO, CL = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value,
                  RoleCode.CLIENT.value)


def normalizar(texto: str) -> str:
    """Sin tildes ni mayúsculas: «Zafíro» y «ZAFIRO» son lo mismo."""
    sin = unicodedata.normalize("NFKD", texto or "")
    return "".join(ch for ch in sin if not unicodedata.combining(ch)).casefold()


@dataclass(frozen=True)
class _Tipo:
    tipo: str
    roles: frozenset[str]
    ficha: str  # una ruta de su ficha, para el control de módulo
    candidatos: Callable[[Session, CurrentUser], Iterable[SearchResult]]


def _staff(user: CurrentUser) -> bool:
    return user.role != CL


def _clientes(db: Session, user: CurrentUser):
    for c in client_list_service.list_clients(db, user):
        yield SearchResult(type="client", id=c.id, title=c.company_name, subtitle="Cliente",
                           href=f"/dashboard/clients/{c.id}")


def _proyectos(db: Session, user: CurrentUser):
    for p in project_service.list_projects(db, user):
        href = f"/dashboard/projects/{p.id}" if _staff(user) else f"/portal/projects/{p.id}"
        yield SearchResult(type="project", id=p.id, title=p.name, subtitle="Proyecto", href=href)


def _tickets(db: Session, user: CurrentUser):
    for t in TicketService(db, user).list():
        href = (f"/dashboard/support-tickets?ticket={t.id}" if _staff(user)
                else f"/portal/tickets?estado=todos&q={url_quote(t.title)}")
        yield SearchResult(type="ticket", id=t.id, title=t.title, subtitle=f"Ticket #{t.id}", href=href,
                           extra=f"#{t.id}")


def _ordenes(db: Session, user: CurrentUser):
    for o in WorkOrderService(db, user).list_orders(None, None):
        if user.role in (SA, AD):
            href = f"/dashboard/work-orders/{o.id}"
        elif user.role == CO:
            href = f"/dashboard/mis-ordenes#orden-{o.id}"
        else:
            href = f"/portal/work-orders/{o.id}"
        yield SearchResult(type="work_order", id=o.id, title=o.title, subtitle=f"Orden {o.number}", href=href,
                           extra=o.number)


def _cotizaciones(db: Session, user: CurrentUser):
    cotizaciones = WorkOrderService(db, user).list_quotes(None, None)
    ids = {q.request_id for q in cotizaciones}
    titulos = dict(db.execute(select(WorkRequest.id, WorkRequest.title).where(
        WorkRequest.id.in_(ids), WorkRequest.organization_id == user.organization_id)).all()) if ids else {}
    for q in cotizaciones:
        href = f"/dashboard/quotes/{q.id}" if _staff(user) else f"/portal/quotes/{q.id}"
        yield SearchResult(type="quote", id=q.id, title=titulos.get(q.request_id, q.number),
                           subtitle=f"Cotización {q.number} v{q.version}", href=href, extra=q.number)


TIPOS = (
    _Tipo("client", frozenset({SA, AD, CO}), "/api/v1/clients/0", _clientes),
    _Tipo("project", frozenset({SA, AD, CO, CL}), "/api/v1/projects/0", _proyectos),
    _Tipo("ticket", frozenset({SA, AD, CO, CL}), "/api/v1/support-tickets/0", _tickets),
    _Tipo("work_order", frozenset({SA, AD, CO, CL}), "/api/v1/work-orders/0", _ordenes),
    _Tipo("quote", frozenset({SA, AD, CL}), "/api/v1/quotes/0", _cotizaciones),
)


def buscar(db: Session, user: CurrentUser, q: str) -> list[SearchResult]:
    termino = normalizar(q.strip())
    if len(termino) < 2:
        return []
    resultados: list[SearchResult] = []
    for t in TIPOS:
        if user.role not in t.roles or not permite_ruta(db, user, "GET", t.ficha):
            continue
        encontrados = 0
        for r in t.candidatos(db, user):
            if termino in normalizar(f"{r.title} {r.extra or ''}"):
                resultados.append(r)
                encontrados += 1
                if encontrados == POR_TIPO:
                    break
    return resultados
