"""Catálogo de modelos de equipos, sus enlaces y su resumen."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.modules.device_catalog.renewal import RenewalReport
from app.modules.device_catalog.schemas import (
    CatalogDeviceCreate,
    CatalogDeviceDetail,
    CatalogDeviceLinkCreate,
    CatalogDeviceLinkRead,
    CatalogDeviceRead,
    CatalogDeviceSummaryRead,
    CatalogDeviceSummaryUpsert,
    CatalogDeviceUpdate,
)
from app.modules.device_catalog.services import device_catalog_service as service
from app.modules.device_catalog.services.device_catalog_service import (
    READ_ROLES,
    SUMMARY_WRITE_ROLES,
    WRITE_ROLES,
)

router = APIRouter(prefix="/catalog/devices", tags=["catalog-devices"])


@router.get("/", response_model=list[CatalogDeviceRead])
def list_catalog_devices(
    brand: str | None = None,
    category: str | None = None,
    subcategory: str | None = None,
    osi_layer: str | None = None,
    segment: str | None = None,
    lifecycle_status: str | None = None,
    poe: bool | None = None,
    stackable: bool | None = None,
    rack_mountable: bool | None = None,
    managed: bool | None = None,
    q: str | None = None,
    current_user: CurrentUser = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_db),
) -> list[CatalogDeviceRead]:
    return service.list_catalog_devices(
        db, current_user, brand, category, subcategory, osi_layer, segment, lifecycle_status,
        poe, stackable, rack_mountable, managed, q,
    )


@router.get("/renewal", response_model=RenewalReport)
def get_renewal_report(
    client_id: int,
    current_user: CurrentUser = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_db),
) -> RenewalReport:
    return service.get_renewal_report(db, current_user, client_id)


@router.get("/{device_id}", response_model=CatalogDeviceDetail)
def get_catalog_device(
    device_id: int,
    current_user: CurrentUser = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_db),
) -> CatalogDeviceDetail:
    return service.get_catalog_device(db, current_user, device_id)


@router.post(
    "/{device_id}/links",
    response_model=CatalogDeviceLinkRead,
    status_code=status.HTTP_201_CREATED,
)
def add_catalog_device_link(
    device_id: int,
    payload: CatalogDeviceLinkCreate,
    current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> CatalogDeviceLinkRead:
    return service.add_catalog_device_link(db, current_user, device_id, payload)


@router.post("/{device_id}/links/{link_id}/check", response_model=CatalogDeviceLinkRead)
def check_catalog_device_link(
    device_id: int,
    link_id: int,
    current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> CatalogDeviceLinkRead:
    """29-P5: comprobar ahora un enlace, sin esperar al barrido diario."""
    return service.check_catalog_device_link(db, current_user, device_id, link_id)


@router.delete("/{device_id}/links/{link_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_catalog_device_link(
    device_id: int,
    link_id: int,
    current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> None:
    return service.delete_catalog_device_link(db, current_user, device_id, link_id)


@router.put("/{device_id}/summary", response_model=CatalogDeviceSummaryRead)
def upsert_catalog_device_summary(
    device_id: int,
    payload: CatalogDeviceSummaryUpsert,
    current_user: CurrentUser = Depends(require_roles(*SUMMARY_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> CatalogDeviceSummaryRead:
    return service.upsert_catalog_device_summary(db, current_user, device_id, payload)


@router.post("/", response_model=CatalogDeviceRead, status_code=status.HTTP_201_CREATED)
def create_catalog_device(
    payload: CatalogDeviceCreate,
    current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> CatalogDeviceRead:
    return service.create_catalog_device(db, current_user, payload)


@router.put("/{device_id}", response_model=CatalogDeviceRead)
def update_catalog_device(
    device_id: int,
    payload: CatalogDeviceUpdate,
    current_user: CurrentUser = Depends(require_roles(*WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> CatalogDeviceRead:
    return service.update_catalog_device(db, current_user, device_id, payload)
