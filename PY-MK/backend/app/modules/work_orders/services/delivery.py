"""Expediente de entrega por orden y proyecto. Una firma solo vale para su versión."""

from __future__ import annotations

import json

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.common.acceso_proyecto import proyecto_gestionable
from app.common.modulos_persona import exigir_destino, permite_destino
from app.core.time_utils import utcnow
from app.db.models.order_delivery import OrderDelivery
from app.db.models.project import Project
from app.db.models.work_order_project import WorkOrderProject
from app.modules.audit.services.audit_service import AuditService
from app.modules.work_orders.schemas import delivery as sc
from app.modules.work_orders.services.delivery_profiles import PROFILES, SLA, normalized
from app.modules.work_orders.services.delivery_sources import Sources
from app.modules.work_orders.services.work_order_service import WorkOrderService


class DeliveryService:
    def __init__(self, srv: WorkOrderService, order_id: int, project_id: int, *, write: bool = False):
        self.db, self.user = srv.db, srv.user
        org = self.user.organization_id
        exigir_destino(self.db, self.user, "projects", editar=write)
        exigir_destino(self.db, self.user, "quotes")
        exigir_destino(self.db, self.user, "work-orders", editar=write)
        # Mismo orden de bloqueo que al editar los vínculos de la orden.
        self.order = srv._order(order_id, bloquear=write)
        self.quote, request = srv._quote(self.order.quote_id)
        self.link = self.db.scalar(select(WorkOrderProject).where(
            WorkOrderProject.organization_id == org, WorkOrderProject.work_order_id == order_id,
            WorkOrderProject.project_id == project_id))
        stmt = srv._proyectos().where(Project.id == project_id, Project.client_id == self.order.client_id)
        if write:
            stmt = stmt.with_for_update().execution_options(populate_existing=True)
        project = self.db.scalar(stmt)
        if not self.link or project is None or request.client_id != self.order.client_id:
            raise HTTPException(404, "Proyecto no disponible para esta orden.")
        self.project = proyecto_gestionable(self.db, self.user, project_id)
        if self.quote.status != "approved":
            raise HTTPException(409, "La entrega requiere una cotización aprobada.")
        if request.service_id and self.project.service_id and request.service_id != self.project.service_id:
            raise HTTPException(409, "Revisa el servicio del proyecto y el de la cotización.")
        self.service_id = request.service_id or self.project.service_id
        if self.service_id:
            exigir_destino(self.db, self.user, "services")
        self.service = (self.quote.catalog_snapshot or {}).get("title") or request.title
        self.rows = list(self.db.scalars(select(OrderDelivery).where(
            OrderDelivery.organization_id == org, OrderDelivery.work_order_id == order_id,
            OrderDelivery.project_id == project_id).order_by(OrderDelivery.revision.desc())))
        self.latest = self.rows[0] if self.rows else None
        self.sources = Sources(srv, project, write)
        for row in self.rows:
            self.sources.check_access(sc.Content.model_validate(row.content))
        self.editable = self.order.status not in ("cancelled", "closed") and all(
            permite_destino(self.db, self.user, code, editar=True) for code in ("projects", "work-orders"))
        if write and not self.editable:
            raise HTTPException(409, "La orden está cerrada o cancelada. Consulta su historial.")
        self.srv = srv

    def _baseline(self, data: sc.Content, saving: bool = False) -> dict:
        return dict(self.sources.snapshot(data, saving), quote_id=self.quote.id, quote_version=self.quote.version,
                    service_id=self.service_id, project_service=self.project.service_id,
                    linked_at=self.link.created_at.isoformat(), link_id=self.link.id)

    def _review(self) -> tuple[bool, list[str]]:
        if not self.latest:
            return False, []
        data = sc.Content.model_validate(self.latest.content)
        issues = []
        stale = self.latest.baseline != self._baseline(data) or normalized(data) != data
        if stale:
            issues.append("Cambió el plan, el vínculo o una evidencia. Revisa y guarda una nueva versión.")
        missing = [e.label for e in data.evidence if not (e.document_id or e.exception)]
        if missing:
            issues.append("Falta evidencia para " + ", ".join(missing) + ".")
        if data.profile != "web" and not data.window_id:
            issues.append("Vincula una ventana autorizada por el cliente.")
        if any(s.status not in ("done", "skipped") for s in self.sources.steps):
            issues.append("Completa los pasos obligatorios del plan del proyecto.")
        if data.profile == "ot":
            plant = next((e.document_id for e in data.evidence if e.code == "plant"), None)
            if plant and (plant not in self.sources.documents or not self.sources.documents[plant].client_approved_at):
                issues.append("Solicita al cliente que apruebe el acta de planta desde su portal.")
            if plant and any(e.document_id == plant for e in data.evidence if e.code != "plant"):
                issues.append("Adjunta el acta de planta como documento independiente.")
        return stale, issues

    def view(self) -> sc.Delivery:
        stale, issues = self._review()
        can_approve = bool(self.latest and self.latest.created_by != self.user.id and
                           not self.latest.approved_at and not issues and self.editable)
        items = [f"{item.quantity.normalize():f} × {item.description}" for item in self.srv._items(self.quote.id)
                 if item.billing != "optional"]
        return sc.Delivery(
            project=self.project.name, quote=self.quote.number, quote_version=self.quote.version,
            service=self.service, scope="\n".join(items)[:2000],
            plan_revision=self.sources.plan.revision if self.sources.plan else None,
            profiles=PROFILES, sla=SLA, documents=list(self.sources.documents.values()),
            windows=self.sources.window_options(), deployments=self.sources.deployment_options(),
            history=[sc.Revision(revision=row.revision, created_by=row.created_by, created_at=row.created_at,
                                 approved_by=row.approved_by, approved_at=row.approved_at, content=row.content,
                                 plan_revision=row.baseline["plan_revision"], documents=row.baseline["documents"])
                     for row in self.rows],
            issues=issues, can_edit=self.editable, can_approve=can_approve, stale=stale,
        )

    def save(self, payload: sc.Save) -> sc.Delivery:
        if (self.latest.revision if self.latest else 0) != payload.revision or (
                bool(self.latest and self.latest.approved_at) != payload.was_approved):
            raise HTTPException(409, "Otra persona modificó el expediente. Actualiza antes de guardar.")
        data = normalized(payload.content)
        baseline = self._baseline(data, saving=True)
        content = data.model_dump(mode="json")
        if self.latest and self.latest.content == content and self.latest.baseline == baseline:
            raise HTTPException(409, "La versión ya contiene estos datos.")
        row = OrderDelivery(organization_id=self.user.organization_id, work_order_id=self.order.id,
                            project_id=self.project.id, revision=payload.revision + 1, created_by=self.user.id,
                            content=content, baseline=baseline)
        self.db.add(row)
        self.latest = row
        self.rows.insert(0, row)
        return self._record("work_order.delivery_saved")

    def approve(self, payload: sc.Approve) -> sc.Delivery:
        row = self.latest
        if not row or row.revision != payload.revision or row.approved_at:
            raise HTTPException(409, "La revisión ya cambió. Actualiza el expediente.")
        if row.created_by == self.user.id:
            raise HTTPException(403, "Otra persona debe revisar y aprobar esta versión.")
        _, issues = self._review()
        if issues:
            raise HTTPException(409, issues[0])
        row.approved_by = self.user.id
        row.approved_at = utcnow()
        return self._record("work_order.delivery_approved")

    def _record(self, action: str) -> sc.Delivery:
        try:
            self.db.flush()
            result = self.view()
            AuditService(self.db).record(
                self.user.organization_id, action, "work_orders", str(self.order.id), self.user.id,
                json.dumps({"project_id": self.project.id, "revision": self.latest.revision,
                            "quote_id": self.quote.id, "delivery_id": self.latest.id}),
            )
        except IntegrityError:
            self.db.rollback()
            raise HTTPException(409, "La entrega cambió. Actualiza antes de continuar.") from None
        return result
