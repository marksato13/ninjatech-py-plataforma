"""Solicitudes, cotizaciones y órdenes de trabajo (planificación 36).

- Todo cambio de estado pasa por ``can_transition`` y ``requires_note``, y deja
  su evento y su auditoría en la misma transacción (R-10).
- Toda consulta filtra por ``organization_id``. Lo ajeno devuelve 404.
- Escribir en una solicitud o en sus cotizaciones bloquea antes la fila de la
  solicitud; en una orden, la de la orden. Así dos decisiones a la vez no se pisan.
"""

from __future__ import annotations

import json
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from fastapi import HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common import accesos
from app.common.modulos_persona import exigir_destino, permite_destino
from app.common.deps.auth import CurrentUser
from app.core.time_utils import utcnow
from app.db.models.audit_log import AuditLog
from app.db.models.client import Client
from app.db.models.client_contact import ClientContact
from app.db.models.client_profile import ClientProfile
from app.db.models.client_site import ClientSite
from app.db.models.enums import RoleCode, UserStatus
from app.db.models.organization import Organization
from app.db.models.organization_alert_threshold import OrganizationAlertThreshold
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.service import Service
from app.db.models.user import User
from app.modules.work_orders.services import quote_catalog
from app.db.models.work_order import Quote, QuoteItem, WorkEvent, WorkOrder, WorkRequest
from app.db.models.work_order_project import WorkOrderProject
from app.db.models.work_order_rating import WorkOrderRating
from app.modules.audit.services.audit_service import AuditService
from app.modules.work_orders.schemas import work_order as sc
from app.modules.work_orders.services.quote_pdf import build_quote_pdf
from app.modules.work_orders.services.states import (
    ADMIN,
    ASSIGNEE,
    CLIENT,
    SYSTEM,
    can_transition,
    requires_note,
)

MAX_PROYECTOS = 50
IGV = Decimal("0.18")
_CENT = Decimal("0.01")
_MAX = Decimal("9999999999.99")
_ADMINS = {RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value}
_TIPO = {WorkRequest: "work_request", Quote: "quote", WorkOrder: "work_order"}
_COLUMNA = {WorkRequest: "request_id", Quote: "quote_id", WorkOrder: "work_order_id"}


def _no(motivo: str) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, motivo)


def _conflicto(texto: str) -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, texto)


def hoy() -> date:
    """La vigencia vence con el día de Lima (UTC-5 todo el año), no con el de UTC."""
    return (utcnow() - timedelta(hours=5)).date()


class WorkOrderService:
    def __init__(self, db: Session, user: CurrentUser):
        self.db = db
        self.user = user
        self.admin = user.role in _ADMINS
        self.client_id: int | None = None
        if user.role == RoleCode.CLIENT.value:
            self.client_id = db.scalar(select(ClientProfile.client_id).where(ClientProfile.user_id == user.id))
        self._auditoria: list[tuple[str, str, str, str]] = []

    # ------------------------------------------------------------ cambios

    def _mover(self, obj, hasta: str, actor: str, nota: str | None = None, interna: bool = False,
               nuevo: bool = False) -> None:
        tipo = _TIPO[type(obj)]
        desde = None if nuevo else obj.status
        if not can_transition(tipo, desde, hasta, actor):
            raise _conflicto("Ese cambio no está permitido en el estado actual.")
        if requires_note(tipo, desde, hasta, actor) and not nota:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Este cambio exige una nota.")
        obj.status = hasta
        if nuevo:
            self.db.add(obj)
        try:
            self.db.flush()
        except IntegrityError:
            self.db.rollback()
            raise _conflicto("Otra persona lo cambió a la vez. Vuelve a cargarlo.") from None
        self.db.add(WorkEvent(
            organization_id=obj.organization_id, from_status=desde, to_status=hasta,
            actor_id=None if actor == SYSTEM else self.user.id, note=nota, internal=interna,
            created_at=utcnow(), **{_COLUMNA[type(obj)]: obj.id},
        ))
        # Sin notas ni montos: la auditoría dice qué pasó.
        self._auditoria.append((f"{tipo}.{hasta}", f"{tipo}s", str(obj.id),
                                json.dumps({"from": desde, "to": hasta, "actor": actor})))

    def _confirmar(self) -> None:
        *previas, ultima = self._auditoria
        self._auditoria = []
        for accion, entidad, ident, meta in previas:
            self.db.add(AuditLog(organization_id=self.user.organization_id, user_id=self.user.id, action=accion,
                                 entity_type=entidad, entity_id=ident, metadata_json=meta))
        accion, entidad, ident, meta = ultima
        try:
            # record() confirma la transacción entera: estados, eventos y auditoría juntos.
            AuditService(self.db).record(self.user.organization_id, accion, entidad, ident, self.user.id, meta)
        except IntegrityError:
            self.db.rollback()
            raise _conflicto("Otra persona lo cambió a la vez. Vuelve a cargarlo.") from None

    # ------------------------------------------------------------ alcance

    def _request(self, request_id: int, bloquear: bool = False) -> WorkRequest:
        stmt = select(WorkRequest).where(
            WorkRequest.id == request_id, WorkRequest.organization_id == self.user.organization_id)
        if not self.admin:
            stmt = stmt.where(WorkRequest.client_id == self.client_id)
        if bloquear:
            stmt = stmt.with_for_update().execution_options(populate_existing=True)
        obj = self.db.scalar(stmt)
        if obj is None:
            raise _no("Solicitud no encontrada")
        return obj

    def _quote(self, quote_id: int, bloquear: bool = False) -> tuple[Quote, WorkRequest]:
        request_id = self.db.scalar(select(Quote.request_id).where(
            Quote.id == quote_id, Quote.organization_id == self.user.organization_id))
        if request_id is None:
            raise _no("Cotización no encontrada")
        try:
            req = self._request(request_id, bloquear)
        except HTTPException:
            raise _no("Cotización no encontrada") from None
        q = self.db.scalar(select(Quote).where(Quote.id == quote_id).execution_options(populate_existing=True))
        if q is None or (not self.admin and q.status == "draft"):
            raise _no("Cotización no encontrada")
        return q, req

    def _ordenes(self):
        stmt = select(WorkOrder).where(WorkOrder.organization_id == self.user.organization_id)
        if self.admin:
            return stmt
        if self.user.role == RoleCode.COLLABORATOR.value:
            return stmt.where(WorkOrder.assigned_to == self.user.id)
        return stmt.where(WorkOrder.client_id == self.client_id)

    def _order(self, order_id: int, bloquear: bool = False) -> WorkOrder:
        stmt = self._ordenes().where(WorkOrder.id == order_id)
        if bloquear:
            stmt = stmt.with_for_update().execution_options(populate_existing=True)
        obj = self.db.scalar(stmt)
        if obj is None:
            raise _no("Orden no encontrada")
        return obj

    def _proyectos(self):
        """Los que esta persona puede ver."""
        stmt = select(Project).where(Project.organization_id == self.user.organization_id)
        if self.admin:
            return stmt
        if self.user.role == RoleCode.COLLABORATOR.value:
            return stmt.where(Project.id.in_(
                select(ProjectMember.project_id).where(ProjectMember.user_id == self.user.id)))
        return stmt.where(Project.client_id.is_not(None), Project.client_id == self.client_id)

    # --------------------------------------------------------- solicitudes

    def list_requests(self, estado: str | None, client_id: int | None = None) -> list[sc.WorkRequestOut]:
        stmt = select(WorkRequest).where(WorkRequest.organization_id == self.user.organization_id)
        if not self.admin:
            stmt = stmt.where(WorkRequest.client_id == self.client_id)
        if client_id is not None:
            stmt = stmt.where(WorkRequest.client_id == client_id)
        if estado:
            stmt = stmt.where(WorkRequest.status == estado)
        return [sc.WorkRequestOut(**self._request_fields(r))
                for r in self.db.scalars(stmt.order_by(WorkRequest.id.desc()).limit(500))]

    def _request_fields(self, request: WorkRequest) -> dict:
        data = self._campos(request, sc.WorkRequestOut)
        if not self.admin or not permite_destino(self.db, self.user, "services"):
            data.update(service_id=None, service_request_id=None)
        return data

    def get_request(self, request_id: int) -> sc.WorkRequestDetailOut:
        r = self._request(request_id)
        return sc.WorkRequestDetailOut(**self._request_fields(r), events=self._eventos(r))

    def create_request(self, p: sc.WorkRequestIn) -> sc.WorkRequestDetailOut:
        if self.admin:
            exigir_destino(self.db, self.user, "clients")
        client_id = p.client_id if self.admin else self.client_id
        if client_id is None:
            if self.admin:
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Falta indicar el cliente")
            raise _no("Cliente no encontrado")
        cliente = self.db.scalar(select(Client.id).where(
            Client.id == client_id, Client.organization_id == self.user.organization_id))
        if cliente is None:
            raise _no("Cliente no encontrado")
        if p.site_id is not None and self.db.scalar(select(ClientSite.id).where(
                ClientSite.id == p.site_id, ClientSite.client_id == client_id)) is None:
            raise _no("Sede no encontrada")
        r = WorkRequest(organization_id=self.user.organization_id, client_id=client_id, site_id=p.site_id,
                        requested_by=self.user.id, title=p.title, description=p.description, priority=p.priority)
        if p.service_id is not None or p.service_request_id is not None:
            if not self.admin:
                raise HTTPException(403, "Solo el equipo comercial puede vincular una oferta.")
            if p.service_id is None:
                raise HTTPException(422, "Selecciona la oferta de la solicitud de servicio.")
            self._lock_policy()
            service = quote_catalog.available(self.db, self.user, p.service_id)
            r.service_id, r.line_id = service.id, service.line_id
            quote_catalog.link_request(self.db, self.user, r, p.service_request_id)
        self._mover(r, "new", ADMIN if self.admin else CLIENT, nuevo=True)
        self._confirmar()
        return self.get_request(r.id)

    def move_request(self, request_id: int, p: sc.WorkRequestStatusIn) -> sc.WorkRequestDetailOut:
        r = self._request(request_id, bloquear=True)
        if p.status == "discarded" and self._abierta(r.id) is not None:
            raise _conflicto("La solicitud tiene una cotización abierta.")
        self._mover(r, p.status, ADMIN, p.note)
        self._confirmar()
        return self.get_request(request_id)

    # -------------------------------------------------------- cotizaciones

    def _abierta(self, request_id: int) -> Quote | None:
        return self.db.scalar(select(Quote).where(
            Quote.request_id == request_id, Quote.status.in_(("draft", "sent")),
        ).execution_options(populate_existing=True))

    def list_quotes(self, estado: str | None, request_id: int | None,
                    client_id: int | None = None) -> list[sc.QuoteOut]:
        # Una sola lectura para toda la bandeja, incluso con 500 cotizaciones.
        stmt = select(Quote, WorkOrder.id).join(WorkRequest, WorkRequest.id == Quote.request_id).outerjoin(
            WorkOrder, (WorkOrder.quote_id == Quote.id) & (WorkOrder.organization_id == Quote.organization_id)
        ).where(
            Quote.organization_id == self.user.organization_id,
            WorkRequest.organization_id == self.user.organization_id)
        if not self.admin:
            stmt = stmt.where(WorkRequest.client_id == self.client_id, Quote.status != "draft")
        if request_id is not None:
            stmt = stmt.where(Quote.request_id == request_id)
        if client_id is not None:
            stmt = stmt.where(WorkRequest.client_id == client_id)
        filas = [self._quote_out(q, order_id) for q, order_id in self.db.execute(stmt.order_by(Quote.id.desc()).limit(500))]
        return [f for f in filas if not estado or f.status == estado]

    def _lock_policy(self, *, write: bool = False) -> None:
        # La organización siempre existe, incluso antes de configurar el primer tope.
        # Mientras se revisa o envía se permite trabajar en otros borradores en paralelo.
        self.db.scalar(select(Organization.id).where(
            Organization.id == self.user.organization_id).with_for_update(read=not write))

    def quote_policy(self) -> sc.QuotePolicy:
        row = self.db.get(OrganizationAlertThreshold, self.user.organization_id, populate_existing=True)
        return sc.QuotePolicy(PEN=row.quote_limit_pen if row else None, USD=row.quote_limit_usd if row else None)

    def update_quote_policy(self, policy: sc.QuotePolicy) -> sc.QuotePolicy:
        self._lock_policy(write=True)
        org = self.user.organization_id
        current = self.quote_policy()
        changed = [code for code in ("PEN", "USD") if getattr(current, code) != getattr(policy, code)]
        if not changed:
            return current
        row = self.db.get(OrganizationAlertThreshold, org) or OrganizationAlertThreshold(organization_id=org)
        row.quote_limit_pen, row.quote_limit_usd = policy.PEN, policy.USD
        self.db.add(row)
        # Un tope anterior no puede recuperar la aprobación al restablecer su valor.
        self.db.execute(update(Quote).where(
            Quote.organization_id == org, Quote.status == "draft", Quote.currency.in_(changed)
        ).values(review_state="idle", review_note=None, review_revision=Quote.review_revision + 1))
        self._auditoria.append(("quote.policy_updated", "organization_alert_thresholds", str(org),
                                json.dumps({"currencies": changed})))
        self._confirmar()
        return self.quote_policy()

    def _review(self, q: Quote) -> sc.QuoteReviewOut:
        limit = getattr(self.quote_policy(), q.currency)
        required = limit is not None and q.total > limit
        state = "not_required" if not required else ("required" if q.review_state == "idle" else q.review_state)
        can_review = (
            state == "pending" and self.user.id not in (q.created_by, q.edited_by)
            and permite_destino(self.db, self.user, "quotes", editar=True)
            and (self.user.role == RoleCode.SUPER_ADMIN.value or accesos.de_persona(self.db, self.user).puede("quotes.review"))
        )
        return sc.QuoteReviewOut(status=state, limit=limit, revision=q.review_revision,
                                 can_review=can_review, note=q.review_note)

    def _draft(self, quote_id: int, revision: int | None) -> tuple[Quote, WorkRequest, sc.QuoteReviewOut]:
        self._lock_policy()
        q, request = self._quote(quote_id, bloquear=True)
        if q.status != "draft":
            raise _conflicto("Solo se modifica un borrador. Vuelve a cargar la cotización.")
        review = self._review(q)
        if revision != q.review_revision and (revision is not None or review.status != "not_required"):
            raise _conflicto("El borrador o su tope cambió. Vuelve a cargar la cotización.")
        return q, request, review

    def review_quote(self, quote_id: int, p: sc.QuoteReviewIn) -> sc.QuoteDetailOut:
        q, _, review = self._draft(quote_id, p.revision)
        if p.decision == "request":
            if review.status != "required":
                raise _conflicto("El borrador no requiere una nueva revisión.")
            state, label = "pending", "Revisión solicitada"
        else:
            if review.status != "pending":
                raise _conflicto("No hay una revisión pendiente.")
            if not review.can_review:
                raise HTTPException(403, "Se requiere otra persona con permiso de revisión de cotizaciones.")
            state, label = ("approved", "Revisión aprobada") if p.decision == "approve" else (
                "changes_requested", "Corrección solicitada")
        if p.decision != "return":
            self._validate_ready(q)
        q.review_state, q.review_note = state, p.note
        q.review_revision += 1
        self.db.add(WorkEvent(
            organization_id=q.organization_id, quote_id=q.id, actor_id=self.user.id,
            from_status="draft", to_status="draft", internal=True,
            note=f"{label} · revisión {p.revision}" + (f". {p.note}" if p.note else ""),
        ))
        self._auditoria.append((f"quote.review_{state}", "quotes", str(q.id),
                                json.dumps({"revision": p.revision})))
        self._confirmar()
        return self.get_quote(q.id)

    @staticmethod
    def _validate_ready(q: Quote) -> None:
        if not q.items:
            raise _conflicto("La cotización no tiene ítems.")
        if not any(i.billing != "optional" for i in q.items):
            raise _conflicto("Incluye al menos una partida que no sea opcional.")
        if q.catalog_snapshot and q.subtotal <= 0:
            raise _conflicto("Completa los precios de la oferta antes de enviarla.")
        if q.valid_until < hoy():
            raise _conflicto("La fecha de vigencia ya pasó.")

    def get_quote(self, quote_id: int) -> sc.QuoteDetailOut:
        q, _ = self._quote(quote_id)
        return sc.QuoteDetailOut(
            **self._quote_out(q, self.db.scalar(select(WorkOrder.id).where(
                WorkOrder.quote_id == q.id, WorkOrder.organization_id == q.organization_id))).model_dump(),
            catalog_snapshot=q.catalog_snapshot,
            review=self._review(q) if self.admin and q.status == "draft" else None,
            items=[sc.QuoteItemOut(**self._campos(i, sc.QuoteItemOut)) for i in self._items(q.id)],
            events=self._eventos(q))

    def quote_pdf(self, quote_id: int) -> tuple[bytes, str]:
        """D-40: el PDF de la misma cotización que ve la pantalla. El cliente no recibe borradores (404)."""
        detalle = self.get_quote(quote_id)  # alcance y borradores: las mismas reglas que la pantalla
        _, req = self._quote(quote_id)
        cliente = self.db.get(Client, req.client_id)
        pdf = build_quote_pdf(detalle, cliente=cliente.company_name if cliente else "", asunto=req.title)
        AuditService(self.db).record(
            self.user.organization_id, "quote.pdf_exported", "quotes", str(quote_id), self.user.id,
            json.dumps({"version": detalle.version, "status": detalle.status}))
        return pdf, f"{detalle.number}-v{detalle.version}.pdf"

    def _poner(self, q: Quote, p: sc.QuoteIn) -> None:
        lineas = [(i.quantity * i.unit_price).quantize(_CENT, ROUND_HALF_UP) for i in p.items]
        subtotal = sum((amount for i, amount in zip(p.items, lineas) if i.billing != "optional"), Decimal("0.00"))
        tax = (subtotal * IGV).quantize(_CENT, ROUND_HALF_UP) if p.with_igv else Decimal("0.00")
        if subtotal + tax > _MAX or any(amount > _MAX for amount in lineas):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "El total es demasiado grande.")
        q.items = [QuoteItem(organization_id=q.organization_id, kind=i.kind, billing=i.billing,
                             description=i.description, quantity=i.quantity, unit_price=i.unit_price, line_total=t)
                   for i, t in zip(p.items, lineas)]
        q.subtotal, q.tax, q.total = subtotal, tax, subtotal + tax
        q.currency, q.valid_until = p.currency, p.valid_until

    def _nueva(self, r: WorkRequest, p: sc.QuoteIn) -> Quote:
        ultima = self.db.scalar(select(func.max(Quote.version)).where(Quote.request_id == r.id)) or 0
        q = Quote(organization_id=r.organization_id, request_id=r.id, version=ultima + 1,
                  number=f"COT-{r.id}-{ultima + 1}", created_by=self.user.id)
        q.catalog_snapshot = quote_catalog.capture(self.db, self.user, r)
        if q.catalog_snapshot and not p.items:
            p = p.model_copy(update={"items": quote_catalog.suggested_items(q.catalog_snapshot)})
        self._poner(q, p)
        self._mover(q, "draft", ADMIN, nuevo=True)
        return q

    def create_quote(self, request_id: int, p: sc.QuoteIn) -> sc.QuoteDetailOut:
        self._lock_policy()
        r = self._request(request_id, bloquear=True)
        if r.status != "reviewing":
            raise _conflicto("Se cotiza una solicitud en revisión.")
        if self._abierta(r.id) is not None:
            raise _conflicto("Ya hay una cotización abierta.")
        q = self._nueva(r, p)
        self._confirmar()
        return self.get_quote(q.id)

    def update_quote(self, quote_id: int, p: sc.QuoteIn, revision: int | None = None) -> sc.QuoteDetailOut:
        q, request, review = self._draft(quote_id, revision)
        if review.status == "pending":
            raise _conflicto("Gerencia debe resolver la revisión antes de editar.")
        if p.refresh_catalog:
            if not request.service_id:
                raise _conflicto("Esta solicitud no tiene una oferta vinculada.")
            q.catalog_snapshot = quote_catalog.capture(self.db, self.user, request)
        if review.status == "changes_requested":
            def values(items):
                return [(i.kind, i.billing, i.description, i.quantity, i.unit_price) for i in items]
            if (q.currency == p.currency and q.valid_until == p.valid_until and values(q.items) == values(p.items)
                    and q.tax == ((q.subtotal * IGV).quantize(_CENT, ROUND_HALF_UP) if p.with_igv else 0)):
                raise _conflicto("Corrige el borrador antes de solicitar otra revisión.")
        self._poner(q, p)
        q.edited_by = self.user.id
        q.review_revision += 1
        q.review_state, q.review_note = "idle", None
        self._auditoria.append(("quote.updated", "quotes", str(q.id), "{}"))
        self._confirmar()
        return self.get_quote(quote_id)

    def send_quote(self, quote_id: int, revision: int | None = None) -> sc.QuoteDetailOut:
        q, r, review = self._draft(quote_id, revision)
        if review.status not in ("not_required", "approved"):
            raise _conflicto("Falta la revisión de gerencia para enviar esta cotización.")
        self._validate_ready(q)
        current = quote_catalog.capture(self.db, self.user, r)
        if q.catalog_snapshot != current:
            raise _conflicto("La oferta cambió. Actualiza la ficha en el borrador y revisa las partidas antes de enviar.")
        q.sent_at = utcnow()
        self._mover(q, "sent", ADMIN)
        self._mover(r, "quoted", SYSTEM)
        self._confirmar()
        return self.get_quote(quote_id)

    def _vencer(self, q: Quote, r: WorkRequest) -> None:
        self._mover(q, "expired", SYSTEM)
        self._mover(r, "reviewing", SYSTEM)

    def _vencida(self, q: Quote) -> bool:
        return q.status == "sent" and q.valid_until < hoy()

    def decide_quote(self, quote_id: int, p: sc.QuoteDecisionIn) -> sc.QuoteDetailOut:
        if self.admin and p.decision == "approved":
            exigir_destino(self.db, self.user, "work-orders", editar=True)
        q, r = self._quote(quote_id, bloquear=True)
        if self._vencida(q):
            self._vencer(q, r)
            self._confirmar()
            raise _conflicto("La cotización venció. Hace falta una versión nueva.")
        # La fecha de decisión se escribe después: _mover valida antes de guardar.
        self._mover(q, p.decision, ADMIN if self.admin else CLIENT, p.note)
        q.decided_at, q.decided_by, q.decision_note = utcnow(), self.user.id, p.note
        if p.decision == "approved":
            self._mover(r, "converted", SYSTEM)
            self._mover(WorkOrder(organization_id=q.organization_id, quote_id=q.id, client_id=r.client_id,
                                  site_id=r.site_id, number=f"OT-{q.id:06d}"),
                        "pending_assignment", SYSTEM, nuevo=True)
        else:
            self._mover(r, "reviewing", SYSTEM)
        self._confirmar()
        return self.get_quote(quote_id)

    def new_version(self, quote_id: int) -> sc.QuoteDetailOut:
        """Copia en borrador. La aprobada ya tiene orden y no se reemplaza (R-04, R-06)."""
        self._lock_policy()
        q, r = self._quote(quote_id, bloquear=True)
        if self._vencida(q):
            self._vencer(q, r)
        if q.status not in ("sent", "expired", "rejected"):
            raise _conflicto("Esta cotización no admite una versión nueva.")
        abierta = self._abierta(r.id)
        if abierta is not None and abierta.id != q.id:
            raise _conflicto("Ya hay una cotización abierta.")
        datos = sc.QuoteIn(
            items=[sc.QuoteItemIn(kind=i.kind, billing=i.billing, description=i.description, quantity=i.quantity,
                                  unit_price=i.unit_price) for i in self._items(q.id)],
            valid_until=max(q.valid_until, hoy()), currency=q.currency, with_igv=q.tax > 0)
        if q.status in ("sent", "expired"):
            self._mover(q, "superseded", SYSTEM)
        if r.status == "quoted":
            self._mover(r, "reviewing", SYSTEM)
        if r.status != "reviewing":
            raise _conflicto("La solicitud ya no admite cotizaciones.")
        nueva = self._nueva(r, datos)
        self._confirmar()
        return self.get_quote(nueva.id)

    # ------------------------------------------------------------- órdenes

    def list_orders(self, estado: str | None, tecnico: int | None, proyecto: int | None = None) -> list[sc.WorkOrderOut]:
        stmt = self._ordenes()
        if proyecto is not None:
            visible = self._proyectos().where(Project.id == proyecto).with_only_columns(Project.id)
            stmt = stmt.where(WorkOrder.id.in_(
                select(WorkOrderProject.work_order_id).where(WorkOrderProject.project_id.in_(visible))))
        if estado:
            stmt = stmt.where(WorkOrder.status == estado)
        if tecnico is not None and self.admin:
            stmt = stmt.where(WorkOrder.assigned_to == tecnico)
        return [self._order_out(o) for o in self.db.scalars(stmt.order_by(WorkOrder.id.desc()).limit(500))]

    def get_order(self, order_id: int) -> sc.WorkOrderDetailOut | sc.WorkOrderTeamDetailOut:
        o = self._order(order_id)
        tipo = sc.WorkOrderDetailOut if self._es_cliente() else sc.WorkOrderTeamDetailOut
        detail = tipo(**self._order_out(o).model_dump(),
                      items=[sc.WorkOrderItemOut(**self._campos(i, sc.WorkOrderItemOut))
                             for i in self._items(o.quote_id) if i.billing != "optional"],
                      events=self._eventos(o),
                      rating=self._valoracion(o.id))
        if self.admin and isinstance(detail, sc.WorkOrderTeamDetailOut):
            detail.delivery_service_id = self._delivery_service_id(o)
        return detail

    def _delivery_service_id(self, order: WorkOrder) -> int | None:
        """Orienta el selector sin restringir los vínculos de seguimiento de otras áreas."""
        if not all(permite_destino(self.db, self.user, code, editar=edit) for code, edit in (
            ("work-orders", True), ("projects", True), ("quotes", False), ("services", False),
        )):
            return None
        org = self.user.organization_id
        return self.db.scalar(select(Service.id)
            .join(WorkRequest, WorkRequest.service_id == Service.id)
            .join(Quote, Quote.request_id == WorkRequest.id)
            .where(Service.organization_id == org, WorkRequest.organization_id == org,
                   WorkRequest.client_id == order.client_id, Quote.organization_id == org,
                   Quote.id == order.quote_id, Quote.status == "approved"))

    # ------------------------------------------------------- valoración (D-44)

    def _valoracion(self, order_id: int) -> sc.WorkOrderRatingOut | None:
        v = self.db.scalar(select(WorkOrderRating).where(
            WorkOrderRating.work_order_id == order_id,
            WorkOrderRating.organization_id == self.user.organization_id))
        return sc.WorkOrderRatingOut(score=v.score, comment=v.comment, created_at=v.created_at) if v else None

    def rate_order(self, order_id: int, p: sc.WorkOrderRatingIn) -> sc.WorkOrderRatingOut:
        """El cliente de la orden la valora una vez, después de su conformidad. Es opcional."""
        if not self._es_cliente():
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Solo el cliente valora su orden.")
        o = self._order(order_id, bloquear=True)  # su empresa y su cliente; si no, 404
        if o.status not in ("accepted", "closed"):
            raise _conflicto("Se valora después de dar la conformidad.")
        if self._valoracion(o.id) is not None:
            raise _conflicto("Ya valoraste esta orden.")
        v = WorkOrderRating(organization_id=o.organization_id, work_order_id=o.id, client_id=o.client_id,
                            score=p.score, comment=p.comment or None, created_by=self.user.id)
        self.db.add(v)
        self.db.flush()
        # La nota queda en la auditoría; el comentario, no: solo en la valoración.
        self._auditoria.append(("work_order.rated", "work_orders", str(o.id),
                                json.dumps({"score": p.score, "with_comment": bool(v.comment)})))
        self._confirmar()
        return self._valoracion(o.id)

    def rating_summary(self, recientes: int = 20) -> sc.WorkOrderRatingSummary:
        """Gestión: promedio y comentarios de su organización. Sin valoraciones, sin promedio."""
        org = self.user.organization_id
        cantidad, promedio = self.db.execute(
            select(func.count(WorkOrderRating.id), func.avg(WorkOrderRating.score))
            .where(WorkOrderRating.organization_id == org)).one()
        filas = self.db.execute(
            select(WorkOrderRating, WorkOrder.number, Client.company_name)
            .join(WorkOrder, WorkOrder.id == WorkOrderRating.work_order_id)
            .join(Client, Client.id == WorkOrderRating.client_id)
            .where(WorkOrderRating.organization_id == org, WorkOrder.organization_id == org)
            .order_by(WorkOrderRating.created_at.desc(), WorkOrderRating.id.desc())
            .limit(recientes)).all()
        return sc.WorkOrderRatingSummary(
            count=cantidad,
            average=round(float(promedio), 2) if cantidad else None,
            recent=[sc.WorkOrderRatingSummaryItem(
                score=v.score, comment=v.comment, created_at=v.created_at, work_order_id=v.work_order_id,
                work_order_number=numero, client_name=cliente) for v, numero, cliente in filas])

    def list_order_projects(self, order_id: int) -> list[sc.WorkOrderProjectOut]:
        o = self._order(order_id)
        filas = self.db.scalars(self._proyectos().where(Project.id.in_(
            select(WorkOrderProject.project_id).where(WorkOrderProject.work_order_id == o.id)))
            .order_by(Project.name, Project.id))
        return [sc.WorkOrderProjectOut(id=x.id, name=x.name) for x in filas]

    def change_order_projects(self, order_id: int, p: sc.WorkOrderProjectsIn) -> list[sc.WorkOrderProjectOut]:
        o = self._order(order_id, bloquear=True)
        # Con su fila bloqueada, ni se borran ni cambian de línea hasta guardar.
        proyectos = {x.id: x for x in self.db.scalars(
            self._proyectos().where(Project.id.in_({*p.add, *p.remove})).order_by(Project.id)
            .with_for_update(read=True).execution_options(populate_existing=True))}
        if not set(p.add) <= set(proyectos):
            raise _no("Proyecto no encontrado")
        if any(proyectos[x].client_id != o.client_id for x in p.add):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "El proyecto no es del cliente de la orden.")
        # Todos, también los que no ve: el máximo es de la orden.
        actuales = {x.project_id: x for x in self.db.scalars(
            select(WorkOrderProject).where(WorkOrderProject.work_order_id == o.id)
            .execution_options(todas_las_lineas=True))}
        nuevos = sorted(set(p.add) - set(actuales))
        quitados = sorted(set(p.remove) & set(actuales) & set(proyectos))
        if nuevos and len(actuales) + len(nuevos) - len(quitados) > MAX_PROYECTOS:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                                f"Una orden abarca hasta {MAX_PROYECTOS} proyectos.")
        if nuevos or quitados:
            for x in quitados:
                self.db.delete(actuales[x])
            for x in nuevos:
                self.db.add(WorkOrderProject(organization_id=o.organization_id, work_order_id=o.id, project_id=x,
                                             created_by=self.user.id))
            self._auditoria.append(("work_order.projects_changed", "work_orders", str(o.id),
                                    json.dumps({"added": nuevos, "removed": quitados})))
            self._confirmar()
        return self.list_order_projects(order_id)

    def assign(self, order_id: int, p: sc.WorkOrderAssignIn) -> sc.WorkOrderTeamDetailOut:
        o = self._order(order_id, bloquear=True)
        tecnico = self.db.scalar(select(User).where(
            User.id == p.assigned_to, User.organization_id == self.user.organization_id))
        if tecnico is None:
            raise _no("Usuario no encontrado")
        if tecnico.role_code != RoleCode.COLLABORATOR or not tecnico.is_active or tecnico.status != UserStatus.ACTIVE:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Se asigna a un colaborador activo.")
        # Antes de tocar la orden: si el cambio no procede, no se guarda nada.
        if not can_transition("work_order", o.status, "assigned", ADMIN):
            raise _conflicto("Ese cambio no está permitido en el estado actual.")
        o.assigned_to = tecnico.id
        o.scheduled_for = p.scheduled_for
        self._mover(o, "assigned", ADMIN)
        self._confirmar()
        return self.get_order(order_id)

    def move_order(self, order_id: int, p: sc.WorkOrderStatusIn) -> sc.WorkOrderOut:
        o = self._order(order_id, bloquear=True)
        desde = o.status
        if self.admin:
            actor = ADMIN
        else:
            actor = CLIENT if self._es_cliente() else ASSIGNEE
        self._mover(o, p.status, actor, p.note, interna=p.internal and actor != CLIENT)
        ahora = utcnow()
        if p.status == "in_progress":
            if desde == "assigned":
                o.started_at = ahora
            elif desde == "completed":  # El cliente observa la entrega (R-12).
                o.completed_at = None
        elif p.status == "completed":
            o.completed_at = ahora
            # Interna: queda en el historial del equipo y no en el dato que ve el cliente.
            o.completion_note = None if p.internal else p.note
        elif p.status == "accepted":
            o.accepted_at = ahora
        elif p.status == "closed":
            o.closed_at = ahora
        self._confirmar()
        return self.get_order(order_id)

    # -------------------------------------------------------------- salida

    def _es_cliente(self) -> bool:
        return self.user.role == RoleCode.CLIENT.value

    @staticmethod
    def _campos(obj, esquema) -> dict:
        return {k: getattr(obj, k) for k in esquema.model_fields}

    def _items(self, quote_id: int) -> list[QuoteItem]:
        return list(self.db.scalars(select(QuoteItem).where(QuoteItem.quote_id == quote_id).order_by(QuoteItem.id)))

    def _eventos(self, obj) -> list[sc.WorkEventOut]:
        columna = getattr(WorkEvent, _COLUMNA[type(obj)])
        stmt = select(WorkEvent).where(columna == obj.id,
                                       WorkEvent.organization_id == self.user.organization_id)
        if self._es_cliente() and isinstance(obj, Quote):
            stmt = stmt.where(WorkEvent.to_status != "draft")
        return [sc.WorkEventOut(from_status=e.from_status, to_status=e.to_status, created_at=e.created_at,
                                note=None if e.internal and self._es_cliente() else e.note)
                for e in self.db.scalars(stmt.order_by(WorkEvent.id))]

    def _quote_out(self, q: Quote, order_id: int | None) -> sc.QuoteOut:
        campos = [k for k in sc.QuoteOut.model_fields if k not in ("status", "work_order_id", "review_pending")]
        return sc.QuoteOut(
            **{k: getattr(q, k) for k in campos},
            status="expired" if self._vencida(q) else q.status,
            review_pending=self.admin and q.status == "draft" and q.review_state == "pending",
            work_order_id=order_id if not self.admin or permite_destino(self.db, self.user, "work-orders") else None)

    def _order_out(self, o: WorkOrder) -> sc.WorkOrderOut | sc.WorkOrderTeamOut:
        sitio = self.db.get(ClientSite, o.site_id) if o.site_id else None
        quote = self.db.get(Quote, o.quote_id)
        solicitud = self.db.get(WorkRequest, quote.request_id)
        base = {
            **{k: getattr(o, k) for k in ("id", "number", "status", "client_id", "scheduled_for", "started_at",
                                          "completed_at", "accepted_at", "closed_at", "completion_note")},
            "client_name": self.db.get(Client, o.client_id).company_name,
            "site_name": sitio.name if sitio else None,
            "site_address": sitio.address if sitio else None,
            "title": solicitud.title,
        }
        if self._es_cliente():
            return sc.WorkOrderOut(**base)
        contacto = self.db.scalar(select(ClientContact).where(ClientContact.client_id == o.client_id)
                                  .order_by(ClientContact.is_primary.desc(), ClientContact.id).limit(1))
        tecnico = self.db.get(User, o.assigned_to) if o.assigned_to else None
        return sc.WorkOrderTeamOut(
            **base, line_id=solicitud.line_id, assigned_to=o.assigned_to, assignee_name=tecnico.full_name if tecnico else None,
            external_number=o.external_number if self.admin else None,
            contact_name=contacto.name if contacto else None, contact_phone=contacto.phone if contacto else None)
