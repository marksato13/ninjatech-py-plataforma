from __future__ import annotations

import json

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.alcance import clientes_visibles
from app.db.models.client import Client
from app.db.models.device import Device
from app.core.time_utils import utcnow
from app.db.models.compliance import ComplianceControl
from app.db.models.enums import RoleCode
from app.db.models.risk import Risk, RiskAsset, RiskControl, Threat, Vulnerability
from app.db.models.user import User
from app.modules.audit.services.audit_service import AuditService
from app.modules.risks.schemas import (
    CatalogEntryCreate,
    RiskAssetCreate,
    RiskAssetUpdate,
    RiskAssociationsUpdate,
    RiskControlUpdate,
    RiskControlWrite,
    RiskCreate,
    RiskUpdate,
)

_ADMINS = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
ACEPTAR_CON_ACCION = "Aceptar un riesgo se hace con la acción «Aceptar riesgo», que pide una justificación."


class RiskService:
    def __init__(self, db: Session, current_user):
        self.db = db
        self.current_user = current_user
        self.audit = AuditService(db)

    def _client(self, client_id: int, *, lock: bool = False) -> Client:
        stmt = select(Client).where(Client.id == client_id, Client.id.in_(clientes_visibles(self.current_user)))
        client = self.db.scalar(stmt.with_for_update() if lock else stmt)
        if not client:
            raise HTTPException(404, "Cliente no encontrado")
        return client

    def get_threshold(self, client_id: int) -> int | None:
        return self._client(client_id).risk_threshold

    def set_threshold(self, client_id: int, threshold: int) -> int:
        client = self._client(client_id, lock=True)
        previous = client.risk_threshold
        if previous != threshold:
            client.risk_threshold = threshold
            self.audit.record(
                self.current_user.organization_id,
                "risk_threshold.updated",
                "clients",
                str(client_id),
                self.current_user.id,
                metadata_json=json.dumps({"previous": previous, "threshold": threshold}),
            )
        return threshold

    def _asset(self, asset_id: int) -> RiskAsset:
        asset = self.db.scalar(select(RiskAsset).join(Client).where(RiskAsset.id == asset_id, Client.id.in_(clientes_visibles(self.current_user))))
        if not asset:
            raise HTTPException(404, "Activo de riesgo no encontrado")
        return asset

    def _risk(self, risk_id: int) -> Risk:
        risk = self.db.scalar(select(Risk).join(Client).where(Risk.id == risk_id, Client.id.in_(clientes_visibles(self.current_user))))
        if not risk:
            raise HTTPException(404, "Riesgo no encontrado")
        return risk

    def _validate_device(self, device_id: int | None, client_id: int) -> None:
        if device_id is None:
            return
        device = self.db.scalar(select(Device).join(Device.integration).where(
            Device.id == device_id, Device.organization_id == self.current_user.organization_id))
        if not device or device.integration.client_id != client_id or device.integration.organization_id != self.current_user.organization_id:
            raise HTTPException(404, "Dispositivo no encontrado")

    def _es_admin(self) -> bool:
        return self.current_user.role in _ADMINS

    def _validate_owner(self, user_id: int | None) -> None:
        """El responsable tiene que ser de la organización. Antes no se comprobaba."""
        if user_id is None:
            return
        owner = self.db.scalar(select(User.id).where(User.id == user_id, User.organization_id == self.current_user.organization_id))
        if owner is None:
            raise HTTPException(404, "Responsable no encontrado")

    def _guard_treatment(self, data: dict, current: Risk | None = None) -> None:
        """25-P3 · regla 1 y tabla de roles.

        - El estado `accepted` y el tratamiento `accept` solo llegan por
          `POST /risks/{id}/accept` (justificación, autor y fecha).
        - Asignar tratamiento y responsable es de administración.
        - Cerrar exige al menos un control implementado (regla 6).
        - Deshacer una aceptación es de administración y la borra del riesgo;
          la decisión anterior sigue en el audit log.
        """
        ya_aceptado = current is not None and current.status == "accepted"
        if not ya_aceptado and (data.get("status") == "accepted" or data.get("treatment") == "accept"):
            raise HTTPException(422, ACEPTAR_CON_ACCION)
        cambia_plan = any(
            k in data and (current is None or data[k] != getattr(current, k)) and (current is not None or data[k] is not None)
            for k in ("treatment", "owner_user_id")
        )
        if cambia_plan and not self._es_admin():
            raise HTTPException(403, "Asignar el tratamiento o el responsable corresponde a administración.")
        if data.get("status") == "closed" and (
            current is None or not any(c.status == "implemented" for c in current.controls)
        ):
            raise HTTPException(422, "Para cerrar un riesgo hace falta al menos un control implementado.")
        if ya_aceptado and (
            data.get("status", "accepted") != "accepted" or data.get("treatment", "accept") != "accept"
        ):
            if not self._es_admin():
                raise HTTPException(403, "Deshacer la aceptación de un riesgo corresponde a administración.")
            data.setdefault("status", "assessed")
            if data.get("treatment") == "accept":
                data["treatment"] = None
            current.acceptance_justification = None
            current.accepted_by_user_id = None
            current.accepted_at = None
            self._revocada = True

    def _catalog_entries(self, model: type[Threat] | type[Vulnerability], ids: list[int]) -> list:
        unique_ids = set(ids)
        if not unique_ids:
            return []
        rows = list(self.db.scalars(
            select(model).where(
                model.id.in_(unique_ids),
                (model.is_global.is_(True)) | (model.organization_id == self.current_user.organization_id),
            )
        ))
        if len(rows) != len(unique_ids):
            raise HTTPException(404, "Una entrada de catálogo no existe")
        return rows

    @staticmethod
    def _scores(data: dict, current: Risk | None = None) -> tuple[int, int | None]:
        likelihood = data.get("likelihood", current.likelihood if current else None)
        impact = data.get("impact", current.impact if current else None)
        inherent = likelihood * impact
        rl = data.get("residual_likelihood", current.residual_likelihood if current else None)
        ri = data.get("residual_impact", current.residual_impact if current else None)
        supplied = data.get("residual_score", current.residual_score if current else None)
        residual = rl * ri if rl is not None and ri is not None else supplied
        if residual is not None and residual > inherent:
            raise HTTPException(422, "El score residual no puede superar el score inherente")
        return inherent, residual

    def list_assets(self, client_id: int | None = None) -> list[RiskAsset]:
        stmt = select(RiskAsset).join(Client).where(Client.id.in_(clientes_visibles(self.current_user)))
        if client_id is not None:
            self._client(client_id)
            stmt = stmt.where(RiskAsset.client_id == client_id)
        return list(self.db.scalars(stmt.order_by(RiskAsset.id)).all())

    def create_asset(self, payload: RiskAssetCreate) -> RiskAsset:
        self._client(payload.client_id); self._validate_device(payload.device_id, payload.client_id)
        self._validate_owner(payload.owner_user_id)
        data = payload.model_dump(); data["business_value"] = max(data["confidentiality"], data["integrity"], data["availability"])
        asset = RiskAsset(**data); self.db.add(asset); self.db.commit(); self.db.refresh(asset)
        self.audit.record(self.current_user.organization_id, "risk_asset.created", "risk_assets", str(asset.id), self.current_user.id)
        return asset

    def update_asset(self, asset_id: int, payload: RiskAssetUpdate) -> RiskAsset:
        asset = self._asset(asset_id); data = payload.model_dump(exclude_unset=True)
        self._validate_device(data.get("device_id", asset.device_id), asset.client_id)
        self._validate_owner(data.get("owner_user_id"))
        for key, value in data.items(): setattr(asset, key, value)
        asset.business_value = max(asset.confidentiality, asset.integrity, asset.availability)
        self.db.commit(); self.db.refresh(asset)
        self.audit.record(self.current_user.organization_id, "risk_asset.updated", "risk_assets", str(asset.id), self.current_user.id)
        return asset

    def delete_asset(self, asset_id: int) -> None:
        asset = self._asset(asset_id); self.db.delete(asset); self.db.commit()
        self.audit.record(self.current_user.organization_id, "risk_asset.deleted", "risk_assets", str(asset_id), self.current_user.id)

    def list_risks(self, client_id: int | None = None) -> list[Risk]:
        stmt = select(Risk).join(Client).where(Client.id.in_(clientes_visibles(self.current_user)))
        if client_id is not None:
            self._client(client_id); stmt = stmt.where(Risk.client_id == client_id)
        return list(self.db.scalars(stmt.order_by(Risk.id)).all())

    def get_risk(self, risk_id: int) -> Risk: return self._risk(risk_id)

    def create_risk(self, payload: RiskCreate) -> Risk:
        self._client(payload.client_id); asset = self._asset(payload.asset_id)
        if asset.client_id != payload.client_id: raise HTTPException(422, "El activo no pertenece al cliente")
        data = payload.model_dump()
        self._guard_treatment(data); self._validate_owner(data.get("owner_user_id"))
        threat_ids = data.pop("threat_ids"); vulnerability_ids = data.pop("vulnerability_ids")
        data["inherent_score"], data["residual_score"] = self._scores(data)
        risk = Risk(**data)
        risk.threats = self._catalog_entries(Threat, threat_ids)
        risk.vulnerabilities = self._catalog_entries(Vulnerability, vulnerability_ids)
        self.db.add(risk); self.db.commit(); self.db.refresh(risk)
        self.audit.record(self.current_user.organization_id, "risk.created", "risks", str(risk.id), self.current_user.id)
        return risk

    def update_risk(self, risk_id: int, payload: RiskUpdate) -> Risk:
        risk = self._risk(risk_id); data = payload.model_dump(exclude_unset=True)
        self._revocada = False
        self._guard_treatment(data, risk); self._validate_owner(data.get("owner_user_id"))
        asset = self._asset(data.get("asset_id", risk.asset_id))
        if asset.client_id != risk.client_id: raise HTTPException(422, "El activo no pertenece al cliente")
        data["inherent_score"], data["residual_score"] = self._scores(data, risk)
        for key, value in data.items(): setattr(risk, key, value)
        self.db.commit(); self.db.refresh(risk)
        self.audit.record(self.current_user.organization_id, "risk.updated", "risks", str(risk.id), self.current_user.id)
        if self._revocada:
            self.audit.record(self.current_user.organization_id, "risk.acceptance_revoked", "risks", str(risk.id), self.current_user.id)
        return risk

    # --- 25-P3 · aceptación y plan de tratamiento -------------------------

    def accept_risk(self, risk_id: int, justification: str) -> Risk:
        """Regla 1: decisión de dirección, con justificación, autor y fecha."""
        risk = self._risk(risk_id)
        if risk.status == "closed":
            raise HTTPException(422, "Un riesgo cerrado no se puede aceptar.")
        risk.treatment = "accept"
        risk.status = "accepted"
        risk.acceptance_justification = justification.strip()
        risk.accepted_by_user_id = self.current_user.id
        risk.accepted_at = utcnow()
        self.db.commit(); self.db.refresh(risk)
        self.audit.record(
            self.current_user.organization_id, "risk.accepted", "risks", str(risk.id), self.current_user.id,
            metadata_json=json.dumps({"residual_score": risk.residual_score, "inherent_score": risk.inherent_score,
                                      "justification": risk.acceptance_justification[:700]}, ensure_ascii=False),
        )
        return risk

    def _risk_control(self, risk: Risk, rc_id: int) -> RiskControl:
        rc = next((c for c in risk.controls if c.id == rc_id), None)
        if rc is None:
            raise HTTPException(404, "Control del riesgo no encontrado")
        return rc

    def add_control(self, risk_id: int, payload: RiskControlWrite) -> Risk:
        risk = self._risk(risk_id)
        if self.db.get(ComplianceControl, payload.control_id) is None:
            raise HTTPException(404, "Control no encontrado")
        if any(c.control_id == payload.control_id for c in risk.controls):
            raise HTTPException(409, "Ese control ya está en el plan de este riesgo")
        self._validate_owner(payload.owner_user_id)
        rc = RiskControl(**payload.model_dump())
        risk.controls.append(rc)
        self.db.commit(); self.db.refresh(risk)
        self.audit.record(self.current_user.organization_id, "risk.control_added", "risks", str(risk.id), self.current_user.id,
                          metadata_json=json.dumps({"control_id": payload.control_id}))
        return risk

    def update_control(self, risk_id: int, rc_id: int, payload: RiskControlUpdate) -> Risk:
        risk = self._risk(risk_id); rc = self._risk_control(risk, rc_id)
        data = payload.model_dump(exclude_unset=True)
        if data.get("status", "x") is None:
            raise HTTPException(422, "El estado del control es obligatorio.")
        self._validate_owner(data.get("owner_user_id"))
        for key, value in data.items(): setattr(rc, key, value)
        self.db.commit(); self.db.refresh(risk)
        self.audit.record(self.current_user.organization_id, "risk.control_updated", "risks", str(risk.id), self.current_user.id,
                          metadata_json=json.dumps({"control_id": rc.control_id, "status": rc.status}))
        return risk

    def remove_control(self, risk_id: int, rc_id: int) -> Risk:
        risk = self._risk(risk_id); rc = self._risk_control(risk, rc_id)
        if risk.status == "closed" and sum(c.status == "implemented" for c in risk.controls if c is not rc) == 0:
            raise HTTPException(422, "Es el único control implementado de un riesgo cerrado: reabre el riesgo antes de quitarlo.")
        control_id = rc.control_id
        risk.controls.remove(rc)
        self.db.commit(); self.db.refresh(risk)
        self.audit.record(self.current_user.organization_id, "risk.control_removed", "risks", str(risk.id), self.current_user.id,
                          metadata_json=json.dumps({"control_id": control_id}))
        return risk

    def delete_risk(self, risk_id: int) -> None:
        risk = self._risk(risk_id); self.db.delete(risk); self.db.commit()
        self.audit.record(self.current_user.organization_id, "risk.deleted", "risks", str(risk_id), self.current_user.id)

    def update_associations(self, risk_id: int, payload: RiskAssociationsUpdate) -> Risk:
        risk = self._risk(risk_id)
        risk.threats = self._catalog_entries(Threat, payload.threat_ids)
        risk.vulnerabilities = self._catalog_entries(Vulnerability, payload.vulnerability_ids)
        self.db.commit(); self.db.refresh(risk)
        self.audit.record(self.current_user.organization_id, "risk.associations_updated", "risks", str(risk.id), self.current_user.id)
        return risk

    def heatmap(self, client_id: int | None = None) -> list[dict]:
        risks = self.list_risks(client_id)
        cells: dict[tuple[int, int], list[Risk]] = {(l, i): [] for l in range(1, 6) for i in range(1, 6)}
        for risk in risks:
            cells[(risk.likelihood, risk.impact)].append(risk)
        return [{"likelihood": l, "impact": i, "risks": r} for (l, i), r in cells.items()]

    def list_catalog(self, model: type[Threat] | type[Vulnerability]) -> list:
        stmt = select(model).where(
            (model.is_global.is_(True)) | (model.organization_id == self.current_user.organization_id)
        ).order_by(model.code)
        return list(self.db.scalars(stmt))

    def create_catalog_entry(self, model: type[Threat] | type[Vulnerability], payload: CatalogEntryCreate):
        code = payload.code.strip().upper()
        exists = self.db.scalar(select(model).where(model.organization_id == self.current_user.organization_id, model.code == code))
        if exists:
            raise HTTPException(409, "Ya existe una entrada con ese código en tu organización")
        entry = model(**payload.model_dump(exclude={"code"}), code=code, organization_id=self.current_user.organization_id, is_global=False)
        self.db.add(entry); self.db.commit(); self.db.refresh(entry)
        return entry
