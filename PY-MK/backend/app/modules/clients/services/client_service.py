from __future__ import annotations

import json

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.alcance import clientes_visibles, ve_cliente
from app.common.filtro_lineas import familias_de
from app.common.modulos_persona import apagados
from app.db.models.client import Client
from app.db.models.client_profile import ClientProfile
from app.db.models.device import Device
from app.db.models.enums import ClientStatus, RoleCode, TicketStatus
from app.db.models.integration import Integration
from app.db.models.support_ticket import SupportTicket
from app.db.models.user import User
from app.db.repositories.base import Repository
from app.modules.audit.services.audit_service import AuditService
from app.modules.clients.schemas import (
    ClientAccessCandidate,
    ClientAccessCreate,
    ClientAccessRead,
    ClientCreate,
    ClientUpdate,
)


class ClientService:
    def __init__(self, db: Session, current_user):
        self.db = db
        self.current_user = current_user
        self._audit = AuditService(db)

    def _client_profile(self) -> ClientProfile | None:
        return self.db.scalar(
            select(ClientProfile).where(ClientProfile.user_id == self.current_user.id)
        )

    def list(self) -> list[Client]:
        if self.current_user.role == RoleCode.CLIENT.value:
            profile = self._client_profile()
            if not profile:
                return []
            stmt = select(Client).where(Client.id == profile.client_id)
        else:
            stmt = select(Client).where(Client.id.in_(clientes_visibles(self.current_user)))
        clients = list(self.db.scalars(stmt).all())
        self._enrich_counts(clients)
        return clients

    def _enrich_counts(self, clients: list[Client]) -> None:
        """Attach devices_count + open_tickets_count attributes on each client."""
        if not clients:
            return
        client_ids = [c.id for c in clients]

        disabled = apagados(self.db, self.current_user)
        if "clients" in disabled:
            return
        inventory = not ({"devices", "integrations"} & disabled) and "sec" in familias_de(self.db, self.current_user)
        device_counts = {} if not inventory else dict(
            self.db.execute(
                select(Integration.client_id, func.count(Device.id))
                .join(Device, Device.integration_id == Integration.id)
                .where(Integration.client_id.in_(client_ids), Device.organization_id == Integration.organization_id)
                .group_by(Integration.client_id)
            ).all()
        )
        ticket_counts = {} if "tickets" in disabled else dict(
            self.db.execute(
                select(SupportTicket.client_id, func.count(SupportTicket.id))
                .where(SupportTicket.client_id.in_(client_ids))
                .where(SupportTicket.organization_id == self.current_user.organization_id,
                       SupportTicket.status.in_([TicketStatus.OPEN, TicketStatus.PENDING, TicketStatus.IN_PROGRESS]))
                .group_by(SupportTicket.client_id)
            ).all()
        )
        for client in clients:
            client.devices_count = device_counts.get(client.id, 0)
            client.open_tickets_count = ticket_counts.get(client.id, 0)

    def get_or_404(self, client_id: int) -> Client:
        client = Repository(self.db).get_by_id(Client, client_id)
        if not client:
            raise HTTPException(status_code=404, detail="Cliente no encontrado")
        if self.current_user.role == RoleCode.CLIENT.value:
            profile = self._client_profile()
            if not profile or profile.client_id != client_id:
                raise HTTPException(status_code=404, detail="Cliente no encontrado")
        elif not ve_cliente(self.db, self.current_user, client_id):
            raise HTTPException(status_code=404, detail="Cliente no encontrado")
        return client

    def create(self, payload: ClientCreate) -> Client:
        if payload.organization_id != self.current_user.organization_id:
            raise HTTPException(status_code=403, detail="No tienes acceso a esa organización")
        client = Client(
            organization_id=payload.organization_id,
            company_name=payload.company_name,
            legal_name=payload.legal_name,
            tax_id=payload.tax_id,
            commercial_status=ClientStatus(payload.commercial_status),
            sector=payload.sector,
            size=payload.size,
            city=payload.city,
            country=payload.country,
            notes=payload.notes,
        )
        self.db.add(client)
        self.db.commit()
        self.db.refresh(client)
        self._audit.record(
            self.current_user.organization_id,
            "client.created",
            "clients",
            str(client.id),
            self.current_user.id,
        )
        return client

    def update(self, client_id: int, payload: ClientUpdate) -> Client:
        client = Repository(self.db).get_by_id(Client, client_id)
        if not client:
            raise HTTPException(status_code=404, detail="Cliente no encontrado")
        if client.organization_id != self.current_user.organization_id:
            raise HTTPException(status_code=404, detail="Cliente no encontrado")
        for field, value in payload.model_dump(exclude_unset=True).items():
            if field in ("company_name", "commercial_status") and value is None:
                continue  # No admiten vacío.
            if field == "commercial_status":
                value = ClientStatus(value)
            setattr(client, field, value)
        self.db.add(client)
        self.db.commit()
        self.db.refresh(client)
        self._audit.record(
            self.current_user.organization_id,
            "client.updated",
            "clients",
            str(client.id),
            self.current_user.id,
        )
        return client

    def delete(self, client_id: int) -> None:
        client = Repository(self.db).get_by_id(Client, client_id)
        if not client:
            raise HTTPException(status_code=404, detail="Cliente no encontrado")
        if client.organization_id != self.current_user.organization_id:
            raise HTTPException(status_code=404, detail="Cliente no encontrado")
        try:
            self.db.delete(client)
            self.db.commit()
        except IntegrityError:
            # Antes respondía 500: sus sedes, contactos, contratos, equipos o
            # tickets lo referencian y la base no deja borrarlo. Nada se pierde.
            self.db.rollback()
            raise HTTPException(
                status_code=409,
                detail="El cliente tiene registros asociados (sedes, contactos, servicios u otros). "
                "Retíralos antes o cambia su estado a pausado.",
            ) from None
        self._audit.record(
            self.current_user.organization_id,
            "client.deleted",
            "clients",
            str(client_id),
            self.current_user.id,
        )

    def _own_client_or_404(self, client_id: int) -> Client:
        client = Repository(self.db).get_by_id(Client, client_id)
        if not client or client.organization_id != self.current_user.organization_id:
            raise HTTPException(status_code=404, detail="Cliente no encontrado")
        return client

    def list_access_candidates(self, client_id: int) -> list[ClientAccessCandidate]:
        """Usuarios activos con rol cliente, de esta organización y sin empresa."""
        self._own_client_or_404(client_id)
        stmt = (
            select(User)
            .outerjoin(ClientProfile, ClientProfile.user_id == User.id)
            .where(
                User.organization_id == self.current_user.organization_id,
                User.role_code == RoleCode.CLIENT,
                User.is_active.is_(True),
                ClientProfile.id.is_(None),
            )
            .order_by(User.full_name)
        )
        return [
            ClientAccessCandidate(user_id=u.id, full_name=u.full_name, email=u.email)
            for u in self.db.scalars(stmt).all()
        ]

    def grant_access(self, client_id: int, payload: ClientAccessCreate) -> ClientAccessRead:
        client = self._own_client_or_404(client_id)
        user = Repository(self.db).get_by_id(User, payload.user_id)
        if not user or user.organization_id != self.current_user.organization_id:
            raise HTTPException(status_code=404, detail="Usuario no encontrado")
        if user.role_code != RoleCode.CLIENT:
            raise HTTPException(status_code=422, detail="Solo un usuario con rol cliente puede entrar al portal de una empresa")
        if not user.is_active:
            raise HTTPException(status_code=422, detail="El usuario está inactivo")
        existing = self.db.scalar(select(ClientProfile).where(ClientProfile.user_id == user.id))
        if existing:
            if existing.client_id == client.id:
                raise HTTPException(status_code=409, detail="El usuario ya tiene acceso a esta empresa")
            raise HTTPException(status_code=409, detail="El usuario ya pertenece a otra empresa; retira ese acceso primero")

        profile = ClientProfile(
            client_id=client.id,
            user_id=user.id,
            position_title=(payload.position_title or "").strip() or None,
        )
        self.db.add(profile)
        try:
            self.db.flush()
        except IntegrityError:
            # Dos altas a la vez: user_id es único.
            self.db.rollback()
            raise HTTPException(status_code=409, detail="El usuario ya pertenece a una empresa") from None
        # record() hace el commit: el acceso y su auditoría se guardan juntos.
        self._audit.record(
            self.current_user.organization_id,
            "client.access_granted",
            "clients",
            str(client.id),
            self.current_user.id,
            metadata_json=json.dumps({"user_id": user.id}),
        )
        return ClientAccessRead(
            client_id=client.id,
            user_id=user.id,
            full_name=user.full_name,
            email=user.email,
            position_title=profile.position_title,
            access_level=profile.access_level,
            phone=profile.phone,
        )

    def revoke_access(self, client_id: int, user_id: int) -> None:
        """Corta el acceso al portal. La cuenta y los datos de la empresa no se tocan."""
        client = self._own_client_or_404(client_id)
        profile = self.db.scalar(
            select(ClientProfile).where(
                ClientProfile.client_id == client.id, ClientProfile.user_id == user_id
            )
        )
        if not profile:
            raise HTTPException(status_code=404, detail="Ese usuario no tiene acceso a esta empresa")
        self.db.delete(profile)
        self._audit.record(
            self.current_user.organization_id,
            "client.access_revoked",
            "clients",
            str(client.id),
            self.current_user.id,
            metadata_json=json.dumps({"user_id": user_id}),
        )

    def list_access(self, client_id: int) -> list[ClientAccessRead]:
        self._own_client_or_404(client_id)
        stmt = (
            select(ClientProfile, User)
            .join(User, ClientProfile.user_id == User.id)
            .where(ClientProfile.client_id == client_id)
            .order_by(User.full_name)
        )
        return [
            ClientAccessRead(
                client_id=profile.client_id,
                user_id=user.id,
                full_name=user.full_name,
                email=user.email,
                position_title=profile.position_title,
                access_level=profile.access_level,
                phone=profile.phone,
            )
            for profile, user in self.db.execute(stmt).all()
        ]
