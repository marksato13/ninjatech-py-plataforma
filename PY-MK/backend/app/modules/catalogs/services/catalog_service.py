"""Reglas de los catálogos: qué es de cada organización, nombres sin repetir y desactivación."""

from __future__ import annotations

import json
import re
import unicodedata

from fastapi import HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models.area import Area
from app.db.models.product import Product
from app.db.models.project import Project
from app.db.models.project_type import ProjectType
from app.db.models.service import Service
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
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


def slugify(value: str) -> str:
    """'Redes y Seguridad' -> 'redes-y-seguridad'."""
    normalized = unicodedata.normalize("NFKD", value)
    ascii_only = normalized.encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]+", "-", ascii_only.lower()).strip("-")


def _visible_to(model, organization_id: int):
    """Registros de la organizacion del usuario, mas los globales.

    Area y ProjectType tienen organization_id nullable: NULL significa
    "catalogo compartido por todas las organizaciones" (los que siembra
    el seed). Cualquier otro valor es dato de un tenant concreto y no
    debe cruzarse. Ver 20-P-10.
    """
    return or_(
        model.organization_id == organization_id,
        model.organization_id.is_(None),
    )


# ---------------------------------------------------------------------------
# Escritura de catalogos (20-P-06)
#
# Hasta ahora solo habia GET: crear un area exigia SQL directo contra la base
# o tocar el seed. Esto convierte Configuracion en un panel de verdad.
#
# Reglas comunes:
#   - Solo admin y super_admin escriben.
#   - Lo que se crea nace con el organization_id de quien lo crea. No hay
#     forma de crear catalogos globales por API: los globales son del seed.
#   - No se borra, se desactiva. Un area referenciada por proyectos
#     historicos no puede desaparecer sin romperlos.
# ---------------------------------------------------------------------------


def _assert_nombre_libre(db: Session, model, name: str, organization_id: int, exclude_id: int | None = None) -> None:
    """Impide duplicados dentro de la misma organizacion.

    No es solo cortesia: sin esto el usuario recibiria un IntegrityError
    crudo de la restriccion unique compuesta (20-P-09).
    """
    stmt = select(model).where(
        model.name == name,
        or_(model.organization_id == organization_id, model.organization_id.is_(None)),
    )
    if exclude_id is not None:
        stmt = stmt.where(model.id != exclude_id)
    if db.scalar(stmt) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Ya existe un registro con el nombre '{name}'",
        )


def _get_editable(db: Session, model, item_id: int, organization_id: int):
    """Recupera un registro propio y editable.

    Un catalogo global (organization_id NULL) se ve pero no se toca: lo
    comparten todas las organizaciones y editarlo afectaria a terceros.
    """
    item = db.scalar(select(model).where(model.id == item_id))
    if item is None:
        raise HTTPException(status_code=404, detail="Registro no encontrado")
    if item.organization_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Este catalogo es global y no puede modificarse desde una organizacion",
        )
    if item.organization_id != organization_id:
        # 404 y no 403: no confirmamos la existencia de datos ajenos.
        raise HTTPException(status_code=404, detail="Registro no encontrado")
    return item


def _contar_uso(db: Session, model, item_id: int, organization_id: int) -> int:
    """Cuantos registros dependen de este catalogo (20-P-07)."""
    if model is Product:
        return db.query(Project).filter(
            Project.product_id == item_id,
            Project.organization_id == organization_id,
        ).count()
    if model is Area:
        return (
            db.query(Project).filter(Project.area_id == item_id).count()
            + db.query(Service).filter(Service.area_id == item_id).count()
            + db.query(Product).filter(Product.area_id == item_id).count()
        )
    return (
        db.query(Project).filter(Project.project_type_id == item_id).count()
        + db.query(Service).filter(Service.project_type_id == item_id).count()
    )


def _crear(db, model, schema_read, payload, current_user, entidad: str):
    name = payload.name.strip()
    _assert_nombre_libre(db, model, name, current_user.organization_id)

    item = model(
        organization_id=current_user.organization_id,
        name=name,
        slug=(payload.slug or slugify(name)),
        is_active=True,
    )
    if getattr(payload, "business_line", None) is not None:
        item.business_line = payload.business_line
    db.add(item)
    db.commit()
    db.refresh(item)

    AuditService(db).record(
        current_user.organization_id,
        f"{entidad}.created",
        entidad,
        str(item.id),
        current_user.id,
        metadata_json=json.dumps({"name": item.name}, ensure_ascii=True),
    )
    return schema_read.model_validate(item)


def _actualizar(db, model, schema_read, item_id, payload, current_user, entidad: str):
    item = _get_editable(db, model, item_id, current_user.organization_id)
    data = payload.model_dump(exclude_unset=True)
    confirm_deactivation = data.pop("confirm_deactivation", False)

    if model is Product and "area_id" in data:
        _check_product_area(db, data["area_id"], current_user.organization_id)

    nuevo = (data.get("name") or item.name).strip()
    if nuevo != item.name:
        _assert_nombre_libre(db, model, nuevo, current_user.organization_id, exclude_id=item.id)

    en_uso = 0
    if data.get("is_active") is False and item.is_active:
        en_uso = _contar_uso(db, model, item.id, current_user.organization_id)
        if en_uso and not confirm_deactivation:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "message": "El catalogo esta en uso; confirme explicitamente la desactivacion",
                    "in_use_by": en_uso,
                },
            )
    if data.get("name"):
        item.name = nuevo
    if model is Product:
        # El identificador original se conserva aunque cambie el nombre.
        for field in ("area_id", "summary"):
            if field in data:
                setattr(item, field, data[field])
    if "is_active" in data and data["is_active"] is not None:
        item.is_active = data["is_active"]
    if "business_line" in data and hasattr(item, "business_line"):
        item.business_line = data["business_line"]

    db.add(item)
    AuditService(db).record(
        current_user.organization_id,
        f"{entidad}.updated",
        entidad,
        str(item.id),
        current_user.id,
        metadata_json=json.dumps(
            {"name": item.name, "is_active": item.is_active, "registros_afectados": en_uso},
            ensure_ascii=True,
        ),
    )
    db.refresh(item)
    return schema_read.model_validate(item)


def _check_product_area(db: Session, area_id: int | None, org_id: int) -> None:
    if area_id is None:
        return
    visible = select(Area.id).where(
        Area.id == area_id, _visible_to(Area, org_id), Area.is_active.is_(True)
    )
    if db.scalar(visible) is None:
        raise HTTPException(status_code=404, detail="Área no disponible")


def list_areas(db: Session, current_user: CurrentUser) -> list[AreaRead]:
    stmt = select(Area).where(
        Area.is_active == True,
        _visible_to(Area, current_user.organization_id),
    )
    return [AreaRead.model_validate(item) for item in db.scalars(stmt).all()]


def list_project_types(db: Session, current_user: CurrentUser) -> list[ProjectTypeRead]:
    stmt = select(ProjectType).where(
        ProjectType.is_active == True,
        _visible_to(ProjectType, current_user.organization_id),
    )
    return [ProjectTypeRead.model_validate(item) for item in db.scalars(stmt).all()]


def list_products(db: Session, current_user: CurrentUser) -> list[ProductRead]:
    # Product.organization_id es NOT NULL: es dato por tenant, nunca catalogo global.
    stmt = select(Product).where(
        Product.is_active == True,
        Product.organization_id == current_user.organization_id,
    )
    return [ProductRead.model_validate(item) for item in db.scalars(stmt).all()]


def create_area(db: Session, current_user: CurrentUser, payload: AreaCreate) -> AreaRead:
    return _crear(db, Area, AreaRead, payload, current_user, "areas")


def update_area(
    db: Session,
    current_user: CurrentUser,
    area_id: int,
    payload: AreaUpdate,
) -> AreaRead:
    return _actualizar(db, Area, AreaRead, area_id, payload, current_user, "areas")


def area_usage(db: Session, current_user: CurrentUser, area_id: int) -> dict[str, int]:
    _get_editable(db, Area, area_id, current_user.organization_id)
    return {"in_use_by": _contar_uso(db, Area, area_id, current_user.organization_id)}


def create_project_type(
    db: Session,
    current_user: CurrentUser,
    payload: ProjectTypeCreate,
) -> ProjectTypeRead:
    return _crear(db, ProjectType, ProjectTypeRead, payload, current_user, "project_types")


def update_project_type(
    db: Session,
    current_user: CurrentUser,
    type_id: int,
    payload: ProjectTypeUpdate,
) -> ProjectTypeRead:
    return _actualizar(
        db, ProjectType, ProjectTypeRead, type_id, payload, current_user, "project_types"
    )


def project_type_usage(db: Session, current_user: CurrentUser, type_id: int) -> dict[str, int]:
    _get_editable(db, ProjectType, type_id, current_user.organization_id)
    return {"in_use_by": _contar_uso(db, ProjectType, type_id, current_user.organization_id)}


def create_product(db: Session, current_user: CurrentUser, payload: ProductCreate) -> ProductRead:
    org_id = current_user.organization_id
    _check_product_area(db, payload.area_id, org_id)
    _assert_nombre_libre(db, Product, payload.name, org_id)
    slug = slugify(payload.name)[:140].rstrip("-")
    if not slug:
        raise HTTPException(status_code=422, detail="Usa letras latinas o números en el nombre")
    item = Product(organization_id=org_id, slug=slug, **payload.model_dump())
    db.add(item)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        duplicate = select(Product.id).where(Product.organization_id == org_id, Product.slug == slug)
        if db.scalar(duplicate) is None:
            raise
        raise HTTPException(
            status_code=409, detail="El identificador ya está en uso. Elige otro nombre."
        ) from exc
    AuditService(db).record(
        org_id, "products.created", "products", str(item.id), current_user.id,
        metadata_json=json.dumps({"name": item.name, "area_id": item.area_id}),
    )
    return ProductRead.model_validate(item)


def list_products_for_management(db: Session, current_user: CurrentUser) -> list[ProductRead]:
    stmt = (
        select(Product)
        .where(Product.organization_id == current_user.organization_id)
        .order_by(Product.name, Product.id)
    )
    return [ProductRead.model_validate(item) for item in db.scalars(stmt).all()]


def edit_product(
    db: Session,
    current_user: CurrentUser,
    product_id: int,
    payload: ProductEdit,
) -> ProductRead:
    return _actualizar(
        db, Product, ProductRead, product_id, payload, current_user, "products"
    )


def update_product(
    db: Session,
    current_user: CurrentUser,
    product_id: int,
    payload: ProductUpdate,
) -> ProductRead:
    return _actualizar(
        db, Product, ProductRead, product_id, payload, current_user, "products"
    )


def product_usage(db: Session, current_user: CurrentUser, product_id: int) -> dict[str, int]:
    _get_editable(db, Product, product_id, current_user.organization_id)
    return {"in_use_by": _contar_uso(db, Product, product_id, current_user.organization_id)}
