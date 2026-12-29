"""Lectura acotada de los documentos, el plan y los registros operativos del proyecto."""

from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy import select

from app.common.modulos_persona import permite_destino
from app.db.models.client_system import ClientSystem
from app.db.models.client_system_deployment import ClientSystemDeployment
from app.db.models.enums import DocStatus
from app.db.models.project import Project
from app.db.models.project_doc import ProjectDoc
from app.db.models.project_plan import ProjectPlan, ProjectPlanStep
from app.db.models.work_window import WorkWindow
from app.modules.work_orders.schemas.delivery import Content, Document, Option
from app.modules.work_orders.services.work_order_service import WorkOrderService, hoy


class Sources:
    def __init__(self, srv: WorkOrderService, project: Project, lock: bool):
        db, user = srv.db, srv.user
        org = user.organization_id

        def rows(query):
            if lock:
                query = query.with_for_update().execution_options(populate_existing=True)
            return db.scalars(query).all()

        self.documents = {
            doc.id: Document(id=doc.id, title=doc.title, version=doc.version, owner=doc.updated_by or doc.created_by,
                             reviewer=doc.verified_by, verified_at=doc.verified_at,
                             client_approved_at=doc.client_decision_at if doc.client_decision == "approved"
                             and doc.client_decision_by is not None else None)
            for doc in rows(select(ProjectDoc).where(
                ProjectDoc.project_id == project.id, ProjectDoc.status == DocStatus.ACTIVE,
                ProjectDoc.enabled.is_(True), ProjectDoc.client_decision.is_distinct_from("changes_requested"),
                (ProjectDoc.expires_on.is_(None) | (ProjectDoc.expires_on >= hoy())),
                ProjectDoc.verified_at.is_not(None), ProjectDoc.verified_by.is_not(None),
            ).order_by(ProjectDoc.id))
        }
        self.plan = db.scalar(select(ProjectPlan).where(
            ProjectPlan.organization_id == org, ProjectPlan.project_id == project.id, ProjectPlan.status == "approved"))
        self.steps = [] if self.plan is None else rows(select(ProjectPlanStep).where(
            ProjectPlanStep.organization_id == org, ProjectPlanStep.plan_id == self.plan.id,
            ProjectPlanStep.required.is_(True)).order_by(ProjectPlanStep.id))
        self.windows = None
        if permite_destino(db, user, "work-windows"):
            self.windows = {w.id: w for w in rows(select(WorkWindow).where(
                WorkWindow.organization_id == org, WorkWindow.project_id == project.id,
                WorkWindow.status.in_(["approved", "in_progress", "completed"]),
                WorkWindow.client_decision_by_user_id.is_not(None), WorkWindow.client_decision_at.is_not(None)).order_by(WorkWindow.id.desc()))}
        self.deployments = None
        if permite_destino(db, user, "deployments") and permite_destino(db, user, "systems"):
            self.deployments = {d.id: d for d in rows(select(ClientSystemDeployment).where(
                ClientSystemDeployment.organization_id == org, ClientSystemDeployment.project_id == project.id,
                ClientSystemDeployment.system_id.in_(select(ClientSystem.id).where(
                    ClientSystem.organization_id == org, ClientSystem.client_id == project.client_id)),
                ClientSystemDeployment.result == "ok", ClientSystemDeployment.smoke_test_passed.is_(True),
            ).order_by(ClientSystemDeployment.id.desc()))}

    def window_options(self) -> list[Option] | None:
        if self.windows is not None:
            return [Option(id=w.id, title=f"#{w.id} · {w.title}") for w in self.windows.values()]
        return None

    def deployment_options(self) -> list[Option] | None:
        if self.deployments is not None:
            return [Option(id=d.id, title=f"#{d.id} · {d.version} ({d.environment_kind})")
                    for d in self.deployments.values()]
        return None

    def check_access(self, data: Content) -> None:
        if (data.window_id and self.windows is None) or (data.deployment_id and self.deployments is None):
            raise HTTPException(403, "Necesitas acceso a los módulos vinculados al expediente.")

    def snapshot(self, data: Content, saving: bool = False) -> dict:
        self.check_access(data)
        selected = {}
        for item in data.evidence:
            if item.document_id is None:
                continue
            doc = self.documents.get(item.document_id)
            if doc is None:
                if saving:
                    raise HTTPException(404, "Documento verificado no disponible en este proyecto.")
                continue
            if saving and doc.version != item.version:
                raise HTTPException(409, "Cambió la versión del documento. Actualiza el expediente.")
            # El campo opcional ausente y el vacío representan la misma evidencia.
            selected[doc.id] = doc.model_dump(mode="json", exclude_none=True)
        window = (self.windows or {}).get(data.window_id)
        deploy = (self.deployments or {}).get(data.deployment_id)
        if saving and data.window_id and window is None:
            raise HTTPException(404, "Ventana autorizada no disponible en este proyecto.")
        if saving and data.deployment_id and deploy is None:
            raise HTTPException(404, "Despliegue verificado no disponible en este proyecto.")
        if saving and deploy and deploy.version != data.artifact:
            raise HTTPException(422, "La versión del artefacto debe coincidir con el despliegue.")
        return {
            "documents": list(selected.values()),
            "plan_revision": self.plan.revision if self.plan else None,
            "template": self.plan.template_version_id if self.plan else None,
            "steps": [[s.id, s.status, s.evidence_doc_id] for s in self.steps],
            "window": [window.id, window.starts_at.isoformat(), window.ends_at.isoformat(),
                       window.client_decision_at.isoformat()] if window else None,
            "deployment": [deploy.id, deploy.version, deploy.environment_kind] if deploy else None,
        }
