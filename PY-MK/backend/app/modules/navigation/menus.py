"""Qué menús ve cada persona. Lo usan el panel, el portal y las metas de Inicio."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.filtro_lineas import familias_de
from app.common.modulos_persona import menus_sin_acceso
from app.core.config import settings
from app.core.features import esta_activa
from app.core.navegacion import SUPERFICIES, Opcion, opciones_de, visible_por_defecto
from app.db.models.alliance import AllianceAssignment
from app.db.models.client_profile import ClientProfile
from app.db.models.enums import RoleCode
from app.db.models.nav_visibility import NavVisibility
from app.db.models.project import Project
from app.db.models.service_capability import ServiceProvider
from app.modules.auth.schemas import CurrentUser


def excepciones(
    db: Session, organization_id: int, superficie: str
) -> dict[tuple[str, str], bool]:
    filas = db.scalars(
        select(NavVisibility).where(
            NavVisibility.organization_id == organization_id,
            NavVisibility.surface == superficie,
        )
    ).all()
    return {(f.item_key, f.audience): f.visible for f in filas}


def capsula_encendida(o: Opcion) -> bool:
    return o.capsula is None or esta_activa(o.capsula, settings.capsulas_activas)


def _visible(o: Opcion, audiencia: str, ex: dict[tuple[str, str], bool]) -> bool:
    if audiencia not in o.permitidas:
        return False
    if not capsula_encendida(o):
        return False
    return ex.get((o.clave, audiencia), visible_por_defecto(o, audiencia))


def claves_visibles(
    db: Session, organization_id: int, superficie: str, audiencia: str
) -> list[str]:
    ex = excepciones(db, organization_id, superficie)
    return [o.clave for o in opciones_de(superficie) if _visible(o, audiencia, ex)]


def menus_de(db: Session, current_user: CurrentUser) -> dict:
    rol = current_user.role
    sin_acceso = menus_sin_acceso(db, current_user)
    salida: dict = {"role": rol, "staff": None, "portal": None, "blocked": sin_acceso,
                    "families": sorted(familias_de(db, current_user))}
    for superficie in ("staff", "portal"):
        if rol in SUPERFICIES[superficie]:
            salida[superficie] = claves_visibles(
                db, current_user.organization_id, superficie, rol
            )
    if rol == RoleCode.PARTNER and not db.scalar(
        select(
            select(AllianceAssignment.id)
            .join(Project, Project.id == AllianceAssignment.project_id)
            .where(
                AllianceAssignment.user_id == current_user.id,
                AllianceAssignment.organization_id == current_user.organization_id,
                Project.organization_id == current_user.organization_id,
            )
            .exists()
        )
    ):
        # Un vínculo de servicio no es un contrato. El aliado puede consultar su ficha
        # personal aunque todavía no tenga una asignación de proyecto.
        if "/portal/projects" in salida["portal"] and "/dashboard/services" not in sin_acceso and db.scalar(
            select(select(ServiceProvider.service_id).where(
                ServiceProvider.organization_id == current_user.organization_id,
                ServiceProvider.user_id == current_user.id,
            ).exists())
        ):
            salida["personal_services_only"] = True
        salida["portal"] = []
    if salida["staff"] is not None:
        salida["staff"] = [x for x in salida["staff"] if x not in sin_acceso]
    if rol == RoleCode.CLIENT:
        # Sin empresa, todo lo que envíe el portal se rechaza: la pantalla lo avisa antes.
        salida["has_company"] = db.scalar(
            select(ClientProfile.id).where(ClientProfile.user_id == current_user.id)
        ) is not None
    # Clasificar únicamente las opciones de esta respuesta. La línea ordena la
    # vista, sin ampliar los permisos de rol, los módulos o el contrato de un aliado.
    visible = set(salida["staff"] or ()) | set(salida["portal"] or ())
    salida["lines"] = {
        item.clave: item.linea
        for surface in ("staff", "portal")
        for item in opciones_de(surface)
        if item.clave in visible
    }
    return salida
