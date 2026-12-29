"""Qué módulos puede usar quien pide, y a qué nivel. Se comprueba en `get_current_user`.

El cálculo está en `app.common.accesos` (37-P); aquí solo se aplica a la petición.
"""

from __future__ import annotations

from fastapi import HTTPException, Request, status
from sqlalchemy.orm import Session

from app.common import accesos
from app.common.filtro_lineas import familias_de
from app.core.modulos import MENUS_DE_FAMILIA, MODULOS, POR_CODIGO, modulo_de
from app.db.models.enums import RoleCode
from app.modules.auth.schemas import CurrentUser

ASIGNABLES = (RoleCode.ADMIN, RoleCode.COLLABORATOR)
SIN_ACCESO = "No tienes acceso a este módulo"
_LEE = ("GET", "HEAD", "OPTIONS")


def apagados(db: Session, user: CurrentUser) -> frozenset[str]:
    """Módulos sin acceso por ajuste personal o por su línea. Al super_admin y al cliente, ninguno.

    Lo de otra familia no cuenta: eso solo impide escribir (ver `de_otra_linea`).
    """
    if user.role not in accesos.AJUSTABLES:
        return frozenset()
    return frozenset(c for c, n in accesos.de_persona(db, user).modulos.items()
                     if n.override == "none" or n.linea == "none" or (n.level == "none" and n.source in ("user", "line")))


def de_otra_linea(familias: frozenset[str]) -> frozenset[str]:
    """Módulos que son solo de una familia en la que no trabaja."""
    return frozenset(m.code for m in MODULOS if m.familia and m.familia not in familias)


def menus_sin_acceso(db: Session, user: CurrentUser) -> list[str]:
    """Menús de los módulos que no puede usar, más las pantallas de una familia que no es suya."""
    if user.role not in accesos.AJUSTABLES:
        return []
    acc = accesos.de_persona(db, user)
    codigos = {c for c, n in acc.modulos.items() if n.level == "none" and n.source != "role"}
    menus = {m for c in codigos if c in POR_CODIGO for m in POR_CODIGO[c].menus}
    fam = familias_de(db, user)
    return sorted(menus.union(*(v for f, v in MENUS_DE_FAMILIA.items() if f not in fam)))


def permite_destino(db: Session, user: CurrentUser, codigo: str, *, editar: bool = False) -> bool:
    """Comprueba también el segundo módulo cuando Comercial cruza una frontera."""
    if user.role == RoleCode.SUPER_ADMIN.value:
        return True
    if user.role != RoleCode.ADMIN.value:
        return False
    nivel = accesos.de_persona(db, user).modulos[codigo].level
    return nivel == "write" or (not editar and nivel == "read")


def exigir_destino(db: Session, user: CurrentUser, codigo: str, *, editar: bool = False) -> None:
    if not permite_destino(db, user, codigo, editar=editar):
        raise HTTPException(status.HTTP_403_FORBIDDEN, SIN_ACCESO)


def exigir_fuentes_consolidado(db: Session, user: CurrentUser, *, con_cliente: bool) -> None:
    """Un informe compuesto requiere todas sus fuentes, incluso si se pide por URL."""
    required = {"reviews", "devices", "integrations", "tickets"}
    if con_cliente:
        required.add("clients")
    if required & apagados(db, user) or "sec" not in familias_de(db, user):
        raise HTTPException(403, "El consolidado requiere acceso a todos los módulos incluidos.")


def exigir(db: Session, user: CurrentUser, request: Request) -> None:
    exigir_ruta(db, user, request.method, request.scope["path"])


def permite_ruta(db: Session, user: CurrentUser, metodo: str, ruta: str) -> bool:
    """Si esta persona pasaría el control de módulo de esa petición. Para quien junta datos de
    varios módulos en una sola respuesta (el buscador, D-41) sin abrir más de lo que abriría cada uno."""
    try:
        exigir_ruta(db, user, metodo, ruta)
    except HTTPException:
        return False
    return True


def exigir_ruta(db: Session, user: CurrentUser, metodo: str, ruta: str) -> None:
    modulo = modulo_de(metodo, ruta)
    if modulo is None or user.role not in accesos.AJUSTABLES:
        return
    n = accesos.de_persona(db, user).modulos[modulo]
    escribe = metodo not in _LEE
    # Apagado a mano o por su línea: nada, ni leer. Vale también si su rol no usa las pantallas del módulo.
    if n.override == "none" or n.linea == "none":
        raise HTTPException(status.HTTP_403_FORBIDDEN, SIN_ACCESO)
    if n.level == "none" and n.source in ("family", "role"):
        # Otra familia: se lee (los datos ya salen filtrados y otras pantallas los consultan), no se escribe.
        # Rol: hay rutas que el rol abre por su cuenta (p. ej. un colaborador asignado a una postulación);
        # las decide `require_roles`, pero una línea en solo lectura también las limita.
        if escribe and (n.source == "family" or n.linea != "write"):
            raise HTTPException(status.HTTP_403_FORBIDDEN, SIN_ACCESO)
        return
    if n.level == "none" or (escribe and n.level != "write"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, SIN_ACCESO)
