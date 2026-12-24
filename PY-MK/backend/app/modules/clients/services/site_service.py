"""Sedes de un cliente (`client_sites`)."""

from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.alcance import clientes_visibles
from app.common.deps.auth import CurrentUser
from app.db.models.client import Client
from app.db.models.client_profile import ClientProfile
from app.db.models.client_site import ClientSite
from app.db.models.enums import RoleCode, SiteStatus
from app.modules.audit.services.audit_service import AuditService
from app.modules.clients.schemas import ClientSiteCreate, ClientSiteUpdate
from app.modules.clients.services.tenencia import cliente_de_mi_org, exigir_texto, hijo_de_mi_org


def _estado(valor: str) -> SiteStatus:
    # Antes `SiteStatus("x")` lanzaba ValueError y la API respondía 500.
    try:
        return SiteStatus(valor)
    except ValueError:
        permitidos = ", ".join(s.value for s in SiteStatus)
        raise HTTPException(status_code=422, detail=f"Estado de sede no válido. Usa: {permitidos}.") from None


class ClientSiteService:
    def __init__(self, db: Session, current_user: CurrentUser) -> None:
        self.db = db
        self.user = current_user
        self._audit = AuditService(db)

    def list(self, client_id: int | None = None) -> list[ClientSite]:
        if self.user.role == RoleCode.CLIENT.value:
            # 05-P-05: un cliente del portal solo ve las sedes de su propia
            # empresa; cualquier client_id que mande en la query se ignora.
            profile = self.db.scalar(select(ClientProfile).where(ClientProfile.user_id == self.user.id))
            if not profile:
                return []
            return list(self.db.scalars(select(ClientSite).where(ClientSite.client_id == profile.client_id)).all())

        stmt = (
            select(ClientSite)
            .join(Client, Client.id == ClientSite.client_id)
            .where(Client.id.in_(clientes_visibles(self.user)))
        )
        if client_id:
            stmt = stmt.where(ClientSite.client_id == client_id)
        return list(self.db.scalars(stmt).all())

    def create(self, payload: ClientSiteCreate) -> ClientSite:
        # Sin esto se podía crear una sede DENTRO del cliente de otra
        # organización mandando su client_id en el payload.
        cliente_de_mi_org(self.db, payload.client_id, self.user.organization_id)
        exigir_texto(payload.model_dump(), "name")
        site = ClientSite(
            client_id=payload.client_id,
            name=payload.name,
            address=payload.address,
            city=payload.city,
            country=payload.country,
            status=_estado(payload.status),
        )
        self.db.add(site)
        self.db.commit()
        self.db.refresh(site)
        self._registrar("client_site.created", site.id)
        return site

    def update(self, site_id: int, payload: ClientSiteUpdate) -> ClientSite:
        site = hijo_de_mi_org(self.db, ClientSite, site_id, self.user.organization_id, "Sede no encontrada")
        cambios = payload.model_dump(exclude_unset=True)
        exigir_texto(cambios, "name", "status")
        for field, value in cambios.items():
            setattr(site, field, _estado(value) if field == "status" else value)
        self.db.add(site)
        self.db.commit()
        self.db.refresh(site)
        self._registrar("client_site.updated", site.id)
        return site

    def delete(self, site_id: int) -> None:
        site = hijo_de_mi_org(self.db, ClientSite, site_id, self.user.organization_id, "Sede no encontrada")
        self.db.delete(site)
        self.db.commit()
        self._registrar("client_site.deleted", site_id)

    def _registrar(self, accion: str, item_id: int) -> None:
        self._audit.record(self.user.organization_id, accion, "client_sites", str(item_id), self.user.id)
