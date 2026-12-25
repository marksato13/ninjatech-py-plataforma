from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.common.alcance import condicion_equipos, ve_equipo, ve_integracion, ve_sede
from app.db.models.client_profile import ClientProfile
from app.db.models.client_site import ClientSite
from app.db.models.device import Device
from app.db.models.enums import RoleCode
from app.db.models.integration import Integration
from app.db.models.user import User
from app.db.repositories.base import Repository
from app.modules.audit.services.audit_service import AuditService
from app.modules.devices.schemas import DeviceCreate, DeviceUpdate
from app.modules.devices.services.device_rules import comprobar_ficha

_RETIRED_STATUS = "retired"


class DeviceService:
    def __init__(self, db: Session, current_user):
        self.db = db
        self.current_user = current_user
        self._audit = AuditService(db)

    def _base_stmt(self):
        return (
            select(Device)
            .outerjoin(Integration, Device.integration_id == Integration.id)
            .outerjoin(ClientSite, Device.site_id == ClientSite.id)
            .where(condicion_equipos(self.current_user))
        )

    def _client_profile(self) -> ClientProfile | None:
        return self.db.scalar(
            select(ClientProfile).where(ClientProfile.user_id == self.current_user.id)
        )

    def list(
        self,
        client_id: int | None = None,
        integration_id: int | None = None,
        site_id: int | None = None,
        device_status: str | None = None,
    ) -> list[Device]:
        if self.current_user.role == RoleCode.CLIENT.value:
            profile = self._client_profile()
            if not profile:
                return []
            stmt = (
                select(Device)
                .outerjoin(Integration, Device.integration_id == Integration.id)
                .outerjoin(ClientSite, Device.site_id == ClientSite.id)
                .where(
                    Device.organization_id == self.current_user.organization_id,
                    or_(
                        Integration.client_id == profile.client_id,
                        ClientSite.client_id == profile.client_id,
                    )
                )
            )
        else:
            stmt = self._base_stmt()
            if client_id:
                stmt = stmt.where(
                    or_(
                        Integration.client_id == client_id,
                        ClientSite.client_id == client_id,
                    )
                )

        if integration_id:
            stmt = stmt.where(Device.integration_id == integration_id)
        if site_id:
            stmt = stmt.where(Device.site_id == site_id)
        if device_status:
            stmt = stmt.where(Device.status == device_status)

        return list(self.db.scalars(stmt).all())

    def query_for_export(
        self,
        client_id: int | None = None,
        integration_id: int | None = None,
        site_id: int | None = None,
        device_status: str | None = None,
        device_type: str | None = None,
        criticality: str | None = None,
    ) -> list[Device]:
        stmt = self._base_stmt().order_by(Device.id).options(
            selectinload(Device.integration).selectinload(Integration.client),
            selectinload(Device.site).selectinload(ClientSite.client),
            selectinload(Device.responsible_user),
        )
        if device_type:
            # Sin tipo cuenta como «Otro», igual que en la pantalla.
            tipo = func.coalesce(func.nullif(Device.device_type, ""), "other")
            stmt = stmt.where(tipo == device_type)
        if criticality:
            stmt = stmt.where(Device.criticality == criticality)
        if client_id:
            stmt = stmt.where(
                or_(
                    Integration.client_id == client_id,
                    ClientSite.client_id == client_id,
                )
            )
        if integration_id:
            stmt = stmt.where(Device.integration_id == integration_id)
        if site_id:
            stmt = stmt.where(Device.site_id == site_id)
        if device_status:
            stmt = stmt.where(Device.status == device_status)
        return list(self.db.scalars(stmt).all())

    def get_or_404(self, device_id: int) -> Device:
        device = Repository(self.db).get_by_id(Device, device_id)
        if not device or device.organization_id != self.current_user.organization_id:
            raise HTTPException(status_code=404, detail="Equipo no encontrado")

        integration = self.db.get(Integration, device.integration_id) if device.integration_id else None
        site = self.db.get(ClientSite, device.site_id) if device.site_id else None

        if self.current_user.role == RoleCode.CLIENT.value:
            profile = self._client_profile()
            site_client_id = site.client_id if site else None
            integration_client_id = integration.client_id if integration else None
            if not profile or (profile.client_id not in {site_client_id, integration_client_id}):
                raise HTTPException(status_code=404, detail="Equipo no encontrado")
        else:
            if not ve_equipo(self.db, self.current_user, device.id):
                raise HTTPException(status_code=404, detail="Equipo no encontrado")

        return device

    def _assert_same_org(self, device: Device) -> None:
        """404 si el equipo no pertenece a la organizacion del usuario.

        404 y no 403, para no confirmar que existe.
        """
        if not ve_equipo(self.db, self.current_user, device.id):
            raise HTTPException(status_code=404, detail="Equipo no encontrado")

    def _assert_site_in_org(self, site_id: int | None) -> None:
        """Una sede ajena (o inexistente) no se puede asignar a un equipo."""
        if site_id is None:
            return
        if not ve_sede(self.db, self.current_user, site_id):
            raise HTTPException(status_code=404, detail="Sede no encontrada")

    def _assert_responsible_in_org(self, user_id: int | None) -> None:
        if user_id is None:
            return
        if self.db.scalar(select(User.id).where(
                User.id == user_id, User.organization_id == self.current_user.organization_id)) is None:
            raise HTTPException(status_code=404, detail="Usuario no encontrado")

    def _assert_one_client(self, integration_id: int | None, site_id: int | None) -> None:
        """Con enlaces a dos clientes, los dos verían el mismo equipo."""
        if integration_id is None or site_id is None:
            return
        integration, site = self.db.get(Integration, integration_id), self.db.get(ClientSite, site_id)
        if integration and site and integration.client_id not in (None, site.client_id):
            raise HTTPException(status_code=422, detail="La sede y la integración son de clientes distintos.")

    def _flush_visible(self, device: Device) -> None:
        """Nadie guarda un equipo que después no vería: queda suelto, sin cliente."""
        try:
            self.db.flush()
        except ValueError:
            # Un enlace antiguo a otra organización: no se confirma que existe.
            self.db.rollback()
            raise HTTPException(status_code=422, detail="Quita o cambia también el otro enlace del equipo.") from None
        if not ve_equipo(self.db, self.current_user, device.id):
            self.db.rollback()
            raise HTTPException(status_code=422, detail="Elige una sede de un cliente que tengas a tu cargo.")

    def create(self, payload: DeviceCreate) -> Device:
        if payload.integration_id is not None:
            if not ve_integracion(self.db, self.current_user, payload.integration_id):
                raise HTTPException(status_code=404, detail="Consola no encontrada")
        self._assert_site_in_org(payload.site_id)
        self._assert_responsible_in_org(payload.responsible_user_id)
        self._assert_one_client(payload.integration_id, payload.site_id)
        datos = payload.model_dump()
        comprobar_ficha(datos, None, self.current_user.role)

        device = Device(organization_id=self.current_user.organization_id, **datos)
        self.db.add(device)
        self._flush_visible(device)
        self.db.commit()
        self.db.refresh(device)
        self._audit.record(
            self.current_user.organization_id,
            "device.created",
            "devices",
            str(device.id),
            self.current_user.id,
        )
        return device

    def update(self, device_id: int, payload: DeviceUpdate) -> Device:
        # Bloqueado: dos cambios a la vez no dejan un par de enlaces que ninguno comprobó.
        device = self.db.scalar(select(Device).where(Device.id == device_id)
                                .with_for_update().execution_options(populate_existing=True))
        if not device:
            raise HTTPException(status_code=404, detail="Equipo no encontrado")
        self._assert_same_org(device)

        data = payload.model_dump(exclude_unset=True)
        comprobar_ficha(data, device, self.current_user.role)
        if "site_id" in data:
            self._assert_site_in_org(data["site_id"])
        if "integration_id" in data and data["integration_id"] is not None:
            if not ve_integracion(self.db, self.current_user, data["integration_id"]):
                raise HTTPException(status_code=404, detail="Consola no encontrada")

        if data.get("responsible_user_id", device.responsible_user_id) != device.responsible_user_id:
            self._assert_responsible_in_org(data.get("responsible_user_id"))
        if {"site_id", "integration_id"} & set(data):
            self._assert_one_client(data.get("integration_id", device.integration_id),
                                    data.get("site_id", device.site_id))

        for field, value in data.items():
            setattr(device, field, value)

        self.db.add(device)
        self._flush_visible(device)
        self.db.commit()
        self.db.refresh(device)
        self._audit.record(
            self.current_user.organization_id,
            "device.updated",
            "devices",
            str(device.id),
            self.current_user.id,
        )
        return device

    def retire(self, device_id: int) -> Device:
        device = Repository(self.db).get_by_id(Device, device_id)
        if not device:
            raise HTTPException(status_code=404, detail="Equipo no encontrado")

        self._assert_same_org(device)

        if device.status == _RETIRED_STATUS:
            raise HTTPException(status_code=409, detail="El equipo ya está retirado")

        device.status = _RETIRED_STATUS
        self.db.add(device)
        self.db.commit()
        self.db.refresh(device)
        self._audit.record(
            self.current_user.organization_id,
            "device.retired",
            "devices",
            str(device.id),
            self.current_user.id,
        )
        return device
