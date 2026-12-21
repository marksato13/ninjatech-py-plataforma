"""26-P2: programa de trabajo de una auditoría.

Quién hace qué:

    administración y auditor líder   arman el programa: altas, bajas,
                                     procedimientos y asignaciones
    auditor asignado                 registra el resultado, la madurez y las
                                     notas de SUS pruebas

Un auditor asignado pasa por la misma regla de independencia que el líder
(ISO 19011): no puede trabajar en proyectos del cliente auditado. Con la
auditoría cerrada, el programa queda de solo lectura.
"""

from __future__ import annotations

import json

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.time_utils import utcnow
from app.db.models.audit import Audit, AuditProgramItem
from app.db.models.enums import RoleCode, UserStatus
from app.db.models.user import User
from app.modules.audit.services.audit_service import AuditService as AuditLogService
from app.modules.audits.cobit2019 import DOMINIOS, OBJETIVOS, POR_CODIGO
from app.modules.audits.schemas import (
    CobitObjectiveRead,
    ProgramItemCreate,
    ProgramItemRead,
    ProgramItemUpdate,
    ProgramSummary,
)
from app.modules.audits.services.audit_service import AuditManagementService

_ADMINS = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
_CAMPOS_DEL_ASIGNADO = {"result", "maturity_level", "notes"}


def catalogo() -> list[CobitObjectiveRead]:
    return [
        CobitObjectiveRead(code=c, domain=c[:3], domain_name=DOMINIOS[c[:3]], title=t) for c, t in OBJETIVOS
    ]


class AuditProgramService:
    def __init__(self, db: Session, current_user):
        self.db = db
        self.user = current_user
        self._auditorias = AuditManagementService(db, current_user)
        self._log = AuditLogService(db)

    # --- acceso -------------------------------------------------------------

    def _audit(self, audit_id: int) -> Audit:
        return self._auditorias.get(audit_id)  # 404 si no la ve

    def _arma_programa(self, audit: Audit) -> bool:
        return self.user.role in _ADMINS or audit.lead_auditor_id == self.user.id

    def _abierta(self, audit: Audit) -> None:
        if audit.status == "closed":
            raise HTTPException(status_code=422, detail="La auditoría está cerrada: el programa ya no cambia.")

    def _item(self, audit: Audit, item_id: int) -> AuditProgramItem:
        item = self.db.scalar(
            select(AuditProgramItem).where(AuditProgramItem.id == item_id, AuditProgramItem.audit_id == audit.id)
        )
        if item is None:
            raise HTTPException(status_code=404, detail="Prueba no encontrada")
        return item

    def _validar_asignado(self, user_id: int | None, audit: Audit) -> None:
        if user_id is None:
            return
        auditor = self.db.get(User, user_id)
        if not auditor or auditor.organization_id != self.user.organization_id:
            raise HTTPException(status_code=404, detail="Auditor no encontrado")
        if not auditor.is_active or auditor.status != UserStatus.ACTIVE or auditor.role_code not in (
            RoleCode.SUPER_ADMIN, RoleCode.ADMIN, RoleCode.COLLABORATOR,
        ):
            raise HTTPException(status_code=422, detail="Elige un auditor activo del equipo.")
        if self._auditorias._is_operationally_responsible(user_id, audit.client_id):
            raise HTTPException(
                status_code=422,
                detail="Ese auditor trabaja en proyectos del cliente auditado (regla de independencia, ISO 19011).",
            )

    # --- lectura ------------------------------------------------------------

    def _leer(self, item: AuditProgramItem) -> ProgramItemRead:
        asignado = self.db.get(User, item.assigned_to) if item.assigned_to else None
        return ProgramItemRead(
            id=item.id, audit_id=item.audit_id, objective_code=item.objective_code,
            objective_title=POR_CODIGO.get(item.objective_code, item.objective_code), procedure=item.procedure,
            assigned_to=item.assigned_to, assigned_to_name=asignado.full_name if asignado else None,
            result=item.result, maturity_level=item.maturity_level, notes=item.notes, tested_at=item.tested_at,
        )

    def resumen(self, audit_id: int) -> ProgramSummary:
        audit = self._audit(audit_id)
        items = list(self.db.scalars(
            select(AuditProgramItem).where(AuditProgramItem.audit_id == audit.id)
            .order_by(AuditProgramItem.objective_code, AuditProgramItem.id)
        ))
        por_resultado = {r: 0 for r in ("not_tested", "effective", "partially_effective", "ineffective")}
        for item in items:
            por_resultado[item.result] = por_resultado.get(item.result, 0) + 1
        probadas = len(items) - por_resultado["not_tested"]
        return ProgramSummary(
            audit_id=audit.id, total=len(items), tested=probadas,
            progress_percentage=round(100 * probadas / len(items), 1) if items else 0.0,
            by_result=por_resultado, items=[self._leer(i) for i in items],
        )

    # --- escritura ----------------------------------------------------------

    def agregar(self, audit_id: int, payload: ProgramItemCreate) -> ProgramSummary:
        audit = self._audit(audit_id)
        if not self._arma_programa(audit):
            raise HTTPException(status_code=403, detail="El programa lo arman administración y el auditor líder.")
        self._abierta(audit)
        if payload.objective_code not in POR_CODIGO:
            raise HTTPException(status_code=422, detail="Ese objetivo no está en el catálogo de COBIT 2019.")
        self._validar_asignado(payload.assigned_to, audit)
        item = AuditProgramItem(audit_id=audit.id, **payload.model_dump())
        self.db.add(item)
        self.db.commit()
        self._registrar(audit, "audit.program_item_added", {"item_id": item.id, "objective": item.objective_code})
        return self.resumen(audit.id)

    def actualizar(self, audit_id: int, item_id: int, payload: ProgramItemUpdate) -> ProgramSummary:
        audit = self._audit(audit_id)
        self._abierta(audit)
        item = self._item(audit, item_id)
        cambios = payload.model_dump(exclude_unset=True)
        if not self._arma_programa(audit):
            if item.assigned_to != self.user.id:
                raise HTTPException(status_code=403, detail="Solo puedes registrar las pruebas que tienes asignadas.")
            if set(cambios) - _CAMPOS_DEL_ASIGNADO:
                raise HTTPException(status_code=403, detail="El procedimiento y la asignación los decide el auditor líder.")
        if cambios.get("result", "x") is None:
            raise HTTPException(status_code=422, detail="El resultado es obligatorio.")
        if "procedure" in cambios and len((cambios["procedure"] or "").strip()) < 10:
            raise HTTPException(status_code=422, detail="Describe el procedimiento de prueba (al menos 10 caracteres).")
        if "assigned_to" in cambios:
            self._validar_asignado(cambios["assigned_to"], audit)
        anterior = item.result
        for campo, valor in cambios.items():
            setattr(item, campo, valor)
        if "result" in cambios and cambios["result"] != anterior:
            item.tested_at = None if item.result == "not_tested" else utcnow()
        self.db.commit()
        self._registrar(audit, "audit.program_item_updated",
                        {"item_id": item.id, "objective": item.objective_code, "result": item.result})
        return self.resumen(audit.id)

    def quitar(self, audit_id: int, item_id: int) -> ProgramSummary:
        audit = self._audit(audit_id)
        if not self._arma_programa(audit):
            raise HTTPException(status_code=403, detail="El programa lo arman administración y el auditor líder.")
        self._abierta(audit)
        item = self._item(audit, item_id)
        if item.result != "not_tested":
            raise HTTPException(status_code=422, detail="Una prueba con resultado registrado no se borra: es evidencia del encargo.")
        objetivo = item.objective_code
        self.db.delete(item)
        self.db.commit()
        self._registrar(audit, "audit.program_item_removed", {"item_id": item_id, "objective": objetivo})
        return self.resumen(audit.id)

    def _registrar(self, audit: Audit, accion: str, datos: dict) -> None:
        self._log.record(self.user.organization_id, accion, "audits", str(audit.id), self.user.id,
                         metadata_json=json.dumps(datos))
