"""Estimaciones internas de un proyecto. Solo los hitos confirmados pasan al portal."""
from __future__ import annotations

import json
from collections import defaultdict
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.acceso_proyecto import proyecto_gestionable
from app.common.deps.auth import CurrentUser
from app.common.filtro_lineas import gestiona
from app.common.modulos_persona import exigir_destino
from app.core.time_utils import utcnow
from app.db.models.estimate import Estimate, EstimateItem, HourSuggestion, MilestoneBatch, RateCard
from app.db.models.payment_milestone import PaymentMilestone
from app.db.models.project import Project
from app.modules.audit.services.audit_service import AuditService
from app.modules.payments import estimate_schemas as sc

_CONFLICT = "Otra persona actualizó la estimación. Vuelve a cargar antes de continuar."


class Estimator:
    def __init__(self, db: Session, user: CurrentUser, project_id: int, *, write=False, hours_only=False):
        self.db, self.user = db, user
        self.scope = {"organization_id": user.organization_id, "project_id": project_id}
        if not hours_only:
            for module in ("projects", "quotes"):
                exigir_destino(db, user, module, editar=write)
        stmt = select(Project).where(Project.id == project_id, Project.organization_id == user.organization_id)
        if write:
            stmt = stmt.with_for_update().execution_options(populate_existing=True)
        project = db.scalar(stmt)
        if not project or (not hours_only and not gestiona(db, project)):
            raise HTTPException(404, "Proyecto no disponible.")
        self.project = proyecto_gestionable(db, user, project_id)

    def _record(self, action, extra):
        try:
            AuditService(self.db).record(self.user.organization_id, f"estimate.{action}", "project_estimate",
                                         str(self.project.id), self.user.id, json.dumps(extra))
        except IntegrityError:
            self.db.rollback()
            raise HTTPException(409, _CONFLICT) from None

    def _list(self, model):
        return select(model).filter_by(**self.scope)

    def _latest(self, revision):
        row = self.db.scalar(self._list(Estimate).order_by(Estimate.version.desc()).limit(1))
        if (row.revision if row else 0) != revision:
            raise HTTPException(409, _CONFLICT)
        return row

    def suggest(self, data: sc.Hours):
        stmt = self._list(HourSuggestion).where(HourSuggestion.user_id == self.user.id,
                                                HourSuggestion.role == data.role)
        entry = self.db.scalar(stmt)
        if not entry:
            entry = HourSuggestion(**self.scope, user_id=self.user.id, role=data.role)
            self.db.add(entry)
        entry.hours = data.hours
        self._record("hours", {"project_id": self.project.id})
        return data

    def _has_milestones(self):
        return (self.db.scalar(self._list(MilestoneBatch).limit(1)) is not None or
                self.db.scalar(self._list(PaymentMilestone).limit(1)) is not None)

    def view(self):
        estimates = self.db.scalars(self._list(Estimate).order_by(Estimate.version.desc())).all()
        items = defaultdict(list)
        if estimates:
            for item in self.db.scalars(select(EstimateItem).where(
                    EstimateItem.organization_id == self.user.organization_id,
                    EstimateItem.estimate_id.in_([e.id for e in estimates])).order_by(EstimateItem.id)):
                items[item.estimate_id].append(sc.Line.model_validate(item))
        versions = []
        for row in estimates:
            lines = items[row.id]
            versions.append(sc.Version(
                version=row.version, revision=row.revision, status=row.status, currency=row.currency,
                items=lines, created_by=row.created_by, reviewed_by=row.reviewed_by, reviewed_at=row.reviewed_at,
                one_time=sum((line.cost() for line in lines if not line.recurring), Decimal(0)),
                monthly=sum((line.cost() for line in lines if line.recurring), Decimal(0))))
        return sc.Overview(versions=versions, rates=[
            sc.Rate(role=r.role, currency=r.currency, unit_cost=r.unit_cost)
            for r in self.db.scalars(self._list(RateCard).order_by(RateCard.role))],
            proposals=[sc.Suggestion.model_validate(r) for r in self.db.scalars(
                self._list(HourSuggestion).order_by(HourSuggestion.id))],
            has_milestones=self._has_milestones(), can_publish=self.project.client_id is not None)

    def save(self, data: sc.Draft):
        old = self._latest(data.revision)
        if old and old.status == "submitted":
            raise HTTPException(409, "Aprueba o devuelve la versión que está en revisión.")
        row = Estimate(**self.scope, created_by=self.user.id, currency=data.currency, status="draft",
                       version=old.version + 1 if old else 1, revision=data.revision + 1)
        self.db.add(row)
        try:
            self.db.flush()
        except IntegrityError:
            self.db.rollback()
            raise HTTPException(409, _CONFLICT) from None
        rates = {r.role: r for r in self.db.scalars(self._list(RateCard).where(RateCard.currency == data.currency))}
        for item in data.items:
            self.db.add(EstimateItem(estimate_id=row.id, organization_id=row.organization_id, **item.model_dump()))
            if item.kind == "labor":
                if item.role not in rates:
                    rates[item.role] = RateCard(**self.scope, role=item.role, currency=data.currency)
                    self.db.add(rates[item.role])
                rates[item.role].unit_cost = item.unit_cost
        self._record("created", {"version": row.version})
        return self.view()

    def decide(self, data: sc.Change):
        row = self._latest(data.revision)
        statuses = {("draft", "submit"): "submitted", ("submitted", "approve"): "approved",
                    ("submitted", "reject"): "rejected"}
        next_status = statuses.get((row.status, data.action))
        if not next_status:
            raise HTTPException(409, "La versión ya no admite esa acción.")
        if next_status != "submitted":
            row.reviewed_by, row.reviewed_at = self.user.id, utcnow()
        row.status = next_status
        row.revision += 1
        self._record(next_status, {"version": row.version})
        return self.view()

    def publish(self, data: sc.Proposal):
        row = self._latest(data.revision)
        if row.status != "approved" or not self.project.client_id:
            raise HTTPException(409, "Necesitas una versión aprobada y un proyecto con cliente.")
        if self._has_milestones():
            raise HTTPException(409, "Este proyecto ya tiene un plan de cobro. Revisa sus hitos.")
        milestones = [PaymentMilestone(**self.scope, title=item.title, amount=value, currency=row.currency,
                                       status="pending", due_date=item.due_date, created_by=self.user.id)
                      for item, value in zip(data.installments, data.amounts(), strict=True)]
        self.db.add_all(milestones)
        self.db.flush()
        ids = [m.id for m in milestones]
        self.db.add(MilestoneBatch(**self.scope, estimate_id=row.id, milestone_ids=ids, confirmed_by=self.user.id))
        self._record("milestones_created", {"version": row.version, "milestone_ids": ids})
        return self.view()
