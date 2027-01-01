"""Avisos del cliente en el portal (D-45).

Un aviso es algo que cambió en las cosas del cliente y que le pide atención o le
cuenta un avance. No se guarda: se calcula de cinco fuentes que el cliente ya ve,
con el mismo alcance que sus pantallas, y solo de los últimos 30 días:

    cotizacion  una cotización enviada y vigente, por responder
    orden       un cambio de estado de una de sus órdenes (no interno, no suyo)
    ticket      una respuesta del equipo o un cambio que espera su aprobación
    documento   un entregable visible para el cliente, nuevo o con versión nueva
    avance      una entrada de la bitácora de un proyecto visible para el cliente

Lo único que se guarda es la marca de leído de cada persona (`client_notice_reads`).
Lo que la persona hizo ella misma no es un aviso. No se envían correos.
"""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser
from app.core.time_utils import utcnow
from app.db.models.client import Client
from app.db.models.client_notice_read import ClientNoticeRead
from app.db.models.client_profile import ClientProfile
from app.db.models.project import Project
from app.db.models.project_tracking import ProjectUpdate
from app.db.models.support_ticket import SupportTicket, SupportTicketEvent
from app.db.models.work_order import WorkEvent, WorkOrder
from app.modules.client_notices.schemas import ClientNotice, ClientNoticeList
from app.modules.docs.services.doc_service import list_project_docs
from app.modules.work_orders.services.work_order_service import WorkOrderService, hoy

VENTANA = timedelta(days=30)
POR_FUENTE = 10
MAXIMO = 25

# Estados de una orden que cuentan un avance al cliente. «accepted» lo da el propio
# cliente y «pending_assignment» es el arranque que ya vio al aprobar la cotización.
_ORDEN = {
    "assigned": "Tu orden {n} ya tiene responsable",
    "in_progress": "Empezó el trabajo de la orden {n}",
    "on_hold": "La orden {n} quedó en pausa",
    "completed": "La orden {n} está terminada y espera tu conformidad",
    "closed": "Se cerró la orden {n}",
    "cancelled": "Se canceló la orden {n}",
}
_TICKET = {
    "team_reply": "El equipo respondió en «{t}»",
    "change_estimated": "Hay un cambio por aprobar en «{t}»",
}
_TICKET_CIERRE = {"resolved": "Se resolvió «{t}»", "closed": "Se cerró «{t}»"}


def _cliente(db: Session, user: CurrentUser) -> int | None:
    """El cliente de esta persona, solo si es de su misma organización."""
    return db.scalar(
        select(ClientProfile.client_id)
        .join(Client, Client.id == ClientProfile.client_id)
        .where(ClientProfile.user_id == user.id, Client.organization_id == user.organization_id)
    )


def _cotizaciones(db: Session, user: CurrentUser) -> list[ClientNotice]:
    dia = hoy()
    salida = []
    for q in WorkOrderService(db, user).list_quotes("sent", None):
        if q.valid_until < dia or q.sent_at is None:
            continue
        salida.append(ClientNotice(
            key=f"cotizacion:{q.id}", kind="cotizacion", title=f"Cotización {q.number} por responder",
            detail=f"Vigente hasta el {q.valid_until.strftime('%d/%m/%Y')}", href=f"/portal/quotes/{q.id}",
            at=q.sent_at, read=False))
    return salida


def _ordenes(db: Session, user: CurrentUser, cliente: int, desde) -> list[ClientNotice]:
    stmt = (
        select(WorkEvent, WorkOrder)
        .join(WorkOrder, WorkOrder.id == WorkEvent.work_order_id)
        .where(
            WorkOrder.organization_id == user.organization_id,
            WorkOrder.client_id == cliente,
            WorkEvent.internal.is_(False),
            WorkEvent.to_status.in_(tuple(_ORDEN)),
            WorkEvent.created_at >= desde,
            (WorkEvent.actor_id.is_(None)) | (WorkEvent.actor_id != user.id),
        )
        .order_by(WorkEvent.created_at.desc(), WorkEvent.id.desc())
        .limit(POR_FUENTE)
    )
    return [
        ClientNotice(key=f"orden:{e.id}", kind="orden", title=_ORDEN[e.to_status].format(n=o.number),
                     detail=e.note, href=f"/portal/work-orders/{o.id}", at=e.created_at, read=False)
        for e, o in db.execute(stmt).all()
    ]


def _tickets(db: Session, user: CurrentUser, cliente: int, desde) -> list[ClientNotice]:
    stmt = (
        select(SupportTicketEvent, SupportTicket)
        .join(SupportTicket, SupportTicket.id == SupportTicketEvent.ticket_id)
        .where(
            SupportTicket.organization_id == user.organization_id,
            SupportTicket.client_id == cliente,
            SupportTicketEvent.created_at >= desde,
            (SupportTicketEvent.user_id.is_(None)) | (SupportTicketEvent.user_id != user.id),
            SupportTicketEvent.event_type.in_((*_TICKET, "status_change")),
        )
        .order_by(SupportTicketEvent.created_at.desc(), SupportTicketEvent.id.desc())
    )
    salida = []
    for e, t in db.execute(stmt).all():
        if e.event_type == "status_change":
            plantilla = _TICKET_CIERRE.get(e.to_status or "")
            if plantilla is None:
                continue
        else:
            plantilla = _TICKET[e.event_type]
        # La respuesta del equipo es lo que el cliente lee; el resto solo cuenta el cambio.
        detalle = e.notes if e.event_type == "team_reply" else None
        salida.append(ClientNotice(key=f"ticket:{e.id}", kind="ticket", title=plantilla.format(t=t.title),
                                   detail=detalle, href=f"/portal/tickets?ticket={t.id}", at=e.created_at,
                                   read=False))
        if len(salida) == POR_FUENTE:
            break
    return salida


def _documentos(db: Session, user: CurrentUser, desde) -> list[ClientNotice]:
    # La misma lista que ve el cliente en Documentos, con todas sus reglas de visibilidad.
    salida = []
    for d in list_project_docs(db, user, None, None, None):
        cuando = d.updated_at or d.created_at
        if cuando is None or cuando < desde:
            continue
        nuevo = d.version <= 1
        salida.append(ClientNotice(
            key=f"documento:{d.id}:{d.version}", kind="documento",
            title=f"Documento nuevo: {d.title}" if nuevo else f"Nueva versión de {d.title}",
            detail=d.summary, href="/portal/documents", at=cuando, read=False))
    salida.sort(key=lambda n: n.at, reverse=True)
    return salida[:POR_FUENTE]


def _avances(db: Session, user: CurrentUser, cliente: int, desde) -> list[ClientNotice]:
    stmt = (
        select(ProjectUpdate, Project)
        .join(Project, Project.id == ProjectUpdate.project_id)
        .where(
            Project.organization_id == user.organization_id,
            Project.client_id == cliente,
            ProjectUpdate.visible_to_client.is_(True),
            ProjectUpdate.created_at >= desde,
        )
        .order_by(ProjectUpdate.created_at.desc(), ProjectUpdate.id.desc())
        .limit(POR_FUENTE)
    )
    return [
        ClientNotice(key=f"avance:{u.id}", kind="avance", title=f"{p.name}: {u.title}", detail=None,
                     href=f"/portal/projects/{p.id}", at=u.created_at, read=False)
        for u, p in db.execute(stmt).all()
    ]


def _todos(db: Session, user: CurrentUser) -> list[ClientNotice]:
    cliente = _cliente(db, user)
    if cliente is None:
        return []
    desde = utcnow() - VENTANA
    avisos = [
        *_cotizaciones(db, user), *_ordenes(db, user, cliente, desde), *_tickets(db, user, cliente, desde),
        *_documentos(db, user, desde), *_avances(db, user, cliente, desde),
    ]
    avisos.sort(key=lambda n: (n.at, n.key), reverse=True)
    avisos = avisos[:MAXIMO]
    leidos = set(db.scalars(select(ClientNoticeRead.notice_key).where(
        ClientNoticeRead.user_id == user.id, ClientNoticeRead.notice_key.in_([n.key for n in avisos]))).all())
    return [n.model_copy(update={"read": n.key in leidos}) for n in avisos]


def listar(db: Session, user: CurrentUser) -> ClientNoticeList:
    avisos = _todos(db, user)
    return ClientNoticeList(items=avisos, unread=sum(not n.read for n in avisos))


def marcar(db: Session, user: CurrentUser, claves: list[str] | None) -> ClientNoticeList:
    """Marca como leídos los avisos indicados, o todos si no se indica ninguno.

    Solo se guardan claves de avisos que esta persona tiene ahora mismo: una clave
    inventada o de otra persona no deja nada escrito.
    """
    avisos = _todos(db, user)
    pendientes = {n.key for n in avisos if not n.read}
    elegidas = pendientes if claves is None else pendientes & set(claves)
    ahora = utcnow()
    for clave in sorted(elegidas):
        db.add(ClientNoticeRead(organization_id=user.organization_id, user_id=user.id,
                                notice_key=clave, read_at=ahora))
    if elegidas:
        db.commit()
    return ClientNoticeList(
        items=[n.model_copy(update={"read": n.read or n.key in elegidas}) for n in avisos],
        unread=sum(not n.read and n.key not in elegidas for n in avisos))
