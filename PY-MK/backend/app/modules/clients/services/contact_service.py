"""Contactos de un cliente (`client_contacts`)."""

from __future__ import annotations

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.common.alcance import clientes_visibles
from app.common.deps.auth import CurrentUser
from app.db.models.client import Client
from app.db.models.client_contact import ClientContact
from app.modules.audit.services.audit_service import AuditService
from app.modules.clients.schemas import ClientContactCreate, ClientContactUpdate
from app.modules.clients.services.tenencia import cliente_de_mi_org, exigir_texto, hijo_de_mi_org


class ClientContactService:
    def __init__(self, db: Session, current_user: CurrentUser) -> None:
        self.db = db
        self.user = current_user
        self._audit = AuditService(db)

    def list(self, client_id: int | None = None) -> list[ClientContact]:
        stmt = (
            select(ClientContact)
            .join(Client, Client.id == ClientContact.client_id)
            .where(Client.id.in_(clientes_visibles(self.user)))
        )
        if client_id:
            stmt = stmt.where(ClientContact.client_id == client_id)
        return list(self.db.scalars(stmt).all())

    def create(self, payload: ClientContactCreate) -> ClientContact:
        cliente_de_mi_org(self.db, payload.client_id, self.user.organization_id)
        datos = payload.model_dump()
        exigir_texto(datos, "name")
        contact = ClientContact(**datos)
        self.db.add(contact)
        self.db.flush()
        if contact.is_primary:
            self._unico_principal(contact)
        self.db.commit()
        self.db.refresh(contact)
        self._registrar("client_contact.created", contact.id)
        return contact

    def update(self, contact_id: int, payload: ClientContactUpdate) -> ClientContact:
        contact = hijo_de_mi_org(self.db, ClientContact, contact_id, self.user.organization_id, "Contacto no encontrado")
        cambios = payload.model_dump(exclude_unset=True)
        exigir_texto(cambios, "name")
        if cambios.get("is_primary", False) is None:
            # La columna no admite null; null se lee como «no es el principal».
            cambios["is_primary"] = False
        for field, value in cambios.items():
            setattr(contact, field, value)
        if cambios.get("is_primary"):
            self._unico_principal(contact)
        self.db.add(contact)
        self.db.commit()
        self.db.refresh(contact)
        self._registrar("client_contact.updated", contact.id)
        return contact

    def delete(self, contact_id: int) -> None:
        contact = hijo_de_mi_org(self.db, ClientContact, contact_id, self.user.organization_id, "Contacto no encontrado")
        self.db.delete(contact)
        self.db.commit()
        self._registrar("client_contact.deleted", contact_id)

    def _unico_principal(self, contact: ClientContact) -> None:
        """Un cliente tiene un solo contacto principal: marcar uno desmarca el resto."""
        self.db.execute(
            update(ClientContact)
            .where(ClientContact.client_id == contact.client_id, ClientContact.id != contact.id)
            .values(is_primary=False)
        )

    def _registrar(self, accion: str, item_id: int) -> None:
        self._audit.record(self.user.organization_id, accion, "client_contacts", str(item_id), self.user.id)
