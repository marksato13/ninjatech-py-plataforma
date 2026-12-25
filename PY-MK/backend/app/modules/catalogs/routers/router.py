"""Áreas, tipos de proyecto y productos."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.catalogs.schemas import (
    AreaCreate,
    AreaRead,
    AreaUpdate,
    ProductCreate,
    ProductEdit,
    ProductRead,
    ProductUpdate,
    ProjectTypeCreate,
    ProjectTypeRead,
    ProjectTypeUpdate,
)
from app.modules.catalogs.services import catalog_service as service

router = APIRouter(prefix="", tags=["catalogs"])

_ADMIN = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
# 20-P-11: áreas, tipos de proyecto y productos son catálogos internos de
# clasificación (para armar/cotizar proyectos), no datos que el portal
# cliente necesite -- el frontend de /portal nunca los consume. Antes se
# leían con solo estar autenticado (Depends(get_current_user)), sin
# ninguna regla explícita que decidiera si el rol client debía verlos.
# Decisión: no los necesita, se restringe.
_CATALOG_READERS = require_roles(
    RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value
)


@router.get("/areas", response_model=list[AreaRead])
def list_areas(
    current_user: CurrentUser = Depends(_CATALOG_READERS),
    db: Session = Depends(get_db),
) -> list[AreaRead]:
    return service.list_areas(db, current_user)


@router.get("/project-types", response_model=list[ProjectTypeRead])
def list_project_types(
    current_user: CurrentUser = Depends(_CATALOG_READERS),
    db: Session = Depends(get_db),
) -> list[ProjectTypeRead]:
    return service.list_project_types(db, current_user)


@router.get("/products", response_model=list[ProductRead])
def list_products(
    current_user: CurrentUser = Depends(_CATALOG_READERS),
    db: Session = Depends(get_db),
) -> list[ProductRead]:
    return service.list_products(db, current_user)


@router.post("/areas", response_model=AreaRead, status_code=status.HTTP_201_CREATED)
def create_area(
    payload: AreaCreate,
    current_user: CurrentUser = Depends(_ADMIN),
    db: Session = Depends(get_db),
) -> AreaRead:
    return service.create_area(db, current_user, payload)


@router.put("/areas/{area_id}", response_model=AreaRead)
def update_area(
    area_id: int,
    payload: AreaUpdate,
    current_user: CurrentUser = Depends(_ADMIN),
    db: Session = Depends(get_db),
) -> AreaRead:
    return service.update_area(db, current_user, area_id, payload)


@router.get("/areas/{area_id}/usage")
def area_usage(
    area_id: int,
    current_user: CurrentUser = Depends(_ADMIN),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    """Cuantos registros quedarian huerfanos al desactivar (20-P-07)."""
    return service.area_usage(db, current_user, area_id)


@router.post(
    "/project-types", response_model=ProjectTypeRead, status_code=status.HTTP_201_CREATED
)
def create_project_type(
    payload: ProjectTypeCreate,
    current_user: CurrentUser = Depends(_ADMIN),
    db: Session = Depends(get_db),
) -> ProjectTypeRead:
    return service.create_project_type(db, current_user, payload)


@router.put("/project-types/{type_id}", response_model=ProjectTypeRead)
def update_project_type(
    type_id: int,
    payload: ProjectTypeUpdate,
    current_user: CurrentUser = Depends(_ADMIN),
    db: Session = Depends(get_db),
) -> ProjectTypeRead:
    return service.update_project_type(db, current_user, type_id, payload)


@router.get("/project-types/{type_id}/usage")
def project_type_usage(
    type_id: int,
    current_user: CurrentUser = Depends(_ADMIN),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    return service.project_type_usage(db, current_user, type_id)


@router.post("/products", response_model=ProductRead, status_code=status.HTTP_201_CREATED)
def create_product(
    payload: ProductCreate,
    current_user: CurrentUser = Depends(_ADMIN),
    db: Session = Depends(get_db),
) -> ProductRead:
    return service.create_product(db, current_user, payload)


@router.get("/products/manage", response_model=list[ProductRead])
def list_products_for_management(
    current_user: CurrentUser = Depends(_ADMIN),
    db: Session = Depends(get_db),
) -> list[ProductRead]:
    return service.list_products_for_management(db, current_user)


@router.patch("/products/{product_id}", response_model=ProductRead)
def edit_product(
    product_id: int,
    payload: ProductEdit,
    current_user: CurrentUser = Depends(_ADMIN),
    db: Session = Depends(get_db),
) -> ProductRead:
    return service.edit_product(db, current_user, product_id, payload)


@router.put("/products/{product_id}", response_model=ProductRead)
def update_product(
    product_id: int,
    payload: ProductUpdate,
    current_user: CurrentUser = Depends(_ADMIN),
    db: Session = Depends(get_db),
) -> ProductRead:
    return service.update_product(db, current_user, product_id, payload)


@router.get("/products/{product_id}/usage")
def product_usage(
    product_id: int,
    current_user: CurrentUser = Depends(_ADMIN),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    return service.product_usage(db, current_user, product_id)
