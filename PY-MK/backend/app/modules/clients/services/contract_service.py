"""Servicios contratados por un cliente (tabla `client_services`).

Se llama «contrato» para no confundirlo con `ClientService`, que es la capa de
servicio de la entidad cliente.
"""

from __future__ import annotations

from datetime import date

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.alcance import clientes_visibles
from app.common.deps.auth import CurrentUser
from app.common.modulos_persona import exigir_destino
from app.db.models.client import Client
from app.db.models.client_service import ClientService as Contract
from app.db.models.enums import RoleCode
from app.db.models.service import Service
from app.modules.audit.services.audit_service import AuditService
from app.modules.clients.schemas import ClientServiceCreate, ClientServiceUpdate
from app.modules.clients.services.tenencia import cliente_de_mi_org, hijo_de_mi_org


def _fechas_en_orden(inicio: date | None, fin: date | None) -> None:
    if inicio and fin and fin < inicio:
        raise HTTPException(status_code=422, detail="La fecha de fin no puede ser anterior a la de inicio.")


class ClientContractService:
    def __init__(self, db: Session, current_user: CurrentUser) -> None:
        self.db = db
        self.user = current_user
        self._audit = AuditService(db)

    def list(self, client_id: int | None = None) -> list[Contract]:
        if self.user.role == RoleCode.ADMIN.value:
            exigir_destino(self.db, self.user, "services")
        stmt = (
            select(Contract)
            .join(Client, Contract.client_id == Client.id)
            .where(Client.id.in_(clientes_visibles(self.user)))
        )
        if client_id:
            stmt = stmt.where(Contract.client_id == client_id)
        return list(self.db.scalars(stmt).all())

    def create(self, payload: ClientServiceCreate) -> Contract:
        exigir_destino(self.db, self.user, "services")
        cliente_de_mi_org(self.db, payload.client_id, self.user.organization_id)
        servicio = self.db.get(Service, payload.service_id)
        if not servicio or servicio.organization_id != self.user.organization_id:
            raise HTTPException(status_code=404, detail="Servicio no encontrado")
        _fechas_en_orden(payload.starts_at, payload.ends_at)

        existente = self.db.scalar(
            select(Contract).where(
                Contract.client_id == payload.client_id,
                Contract.service_id == payload.service_id,
            )
        )
        if existente:
            raise HTTPException(status_code=409, detail="El cliente ya tiene ese servicio")

        contrato = Contract(**payload.model_dump())
        self.db.add(contrato)
        self.db.commit()
        self.db.refresh(contrato)
        self._registrar("client_service.created", contrato.id)
        return contrato

    def update(self, contract_id: int, payload: ClientServiceUpdate) -> Contract:
        exigir_destino(self.db, self.user, "services")
        contrato = self._de_mi_org(contract_id)
        cambios = payload.model_dump(exclude_unset=True)
        _fechas_en_orden(
            cambios.get("starts_at", contrato.starts_at),
            cambios.get("ends_at", contrato.ends_at),
        )
        for field, value in cambios.items():
            setattr(contrato, field, value)
        self.db.add(contrato)
        self.db.commit()
        self.db.refresh(contrato)
        self._registrar("client_service.updated", contrato.id)
        return contrato

    def delete(self, contract_id: int) -> None:
        exigir_destino(self.db, self.user, "services")
        contrato = self._de_mi_org(contract_id)
        self.db.delete(contrato)
        self.db.commit()
        self._registrar("client_service.deleted", contract_id)

    def _de_mi_org(self, contract_id: int) -> Contract:
        return hijo_de_mi_org(self.db, Contract, contract_id, self.user.organization_id, "El cliente no tiene ese servicio")

    def _registrar(self, accion: str, item_id: int) -> None:
        self._audit.record(self.user.organization_id, accion, "client_services", str(item_id), self.user.id)
