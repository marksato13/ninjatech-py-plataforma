"""Acceso efectivo de una persona: por módulo y por permiso fino (37-P).

El nivel de un módulo se decide en este orden:

    1. rol        `write` si el rol usa alguna pantalla del módulo; si no, `none`. Es el techo.
    2. familia    un módulo Sec o Dev fuera de las familias de sus líneas: `none`.
    3. línea      cada línea puede limitar un módulo a `read` o `none`; con varias, la más generosa.
    4. persona    el ajuste del super_admin gana a la línea, nunca al rol ni a la familia.

super_admin y cliente quedan fuera: el primero lo tiene todo y el segundo usa el portal.

La familia se aplica como hasta ahora: el menú no se muestra y no se escribe, pero leer
sí, porque los datos de sus clientes ya salen filtrados y otras pantallas los consultan.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from dataclasses import dataclass, field

from fastapi import Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import capacidades as cap
from app.core.modulos import MODULOS, POR_CODIGO
from app.db.models.acceso import LineModulePolicy, UserCapability
from app.db.models.business_line import BusinessLine, UserLine
from app.db.models.enums import RoleCode
from app.db.models.user_module_block import UserModuleBlock

NIVELES = ("none", "read", "write")
_ORDEN = {n: i for i, n in enumerate(NIVELES)}
AJUSTABLES = frozenset({RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value})
_AMBAS = frozenset({"sec", "dev"})


def menor(a: str, b: str) -> str:
    return a if _ORDEN[a] <= _ORDEN[b] else b


def techo(rol: str, modulo: str) -> str:
    return "write" if rol in POR_CODIGO[modulo].roles else "none"


@dataclass(frozen=True)
class Nivel:
    level: str
    source: str  # role | family | line | user
    override: str | None = None
    # Lo que permiten sus líneas, sea cual sea el origen del nivel. `exigir` lo aplica también a lo que
    # el rol abre por su cuenta y a lo de otra familia (37-P).
    linea: str = "write"


@dataclass
class Datos:
    """Lo que hace falta de la organización para calcular, leído una vez."""

    activas: dict[int, str | None]  # línea activa -> familia
    politicas: dict[int, dict[str, str]] = field(default_factory=dict)


def datos(db: Session, organization_id: int) -> Datos:
    activas = dict(db.execute(select(BusinessLine.id, BusinessLine.family).where(
        BusinessLine.organization_id == organization_id, BusinessLine.is_active.is_(True))).all())
    politicas: dict[int, dict[str, str]] = {}
    if activas:
        for lid, mod, lvl in db.execute(select(
                LineModulePolicy.line_id, LineModulePolicy.module, LineModulePolicy.level).where(
                LineModulePolicy.line_id.in_(activas))):
            politicas.setdefault(lid, {})[mod] = lvl
    return Datos(activas, politicas)


def familias(rol: str, suyas: set[int], d: Datos) -> frozenset[str]:
    """Igual que `filtro_lineas.familias_de`: solo al admin con algunas líneas le recorta familias."""
    if rol != RoleCode.ADMIN.value:
        return _AMBAS
    suyas = suyas & d.activas.keys()
    if suyas == set(d.activas):
        return _AMBAS
    return frozenset(f for x in suyas for f in ((d.activas[x],) if d.activas[x] else _AMBAS))


def calcular(rol: str, suyas: set[int], ajustes: dict[str, str], d: Datos) -> dict[str, Nivel]:
    """Nivel de cada módulo. `suyas`: sus líneas; `ajustes`: módulo -> nivel fijado por el super_admin."""
    if rol not in AJUSTABLES:
        lvl = "write" if rol == RoleCode.SUPER_ADMIN.value else "none"
        return {m.code: Nivel(lvl, "role") for m in MODULOS}
    fam = familias(rol, suyas, d)
    lineas = suyas & d.activas.keys()
    out: dict[str, Nivel] = {}
    for m in MODULOS:
        tope = techo(rol, m.code)
        propio = ajustes.get(m.code)
        # Una línea que no dice nada no limita; con varias, gana la más generosa.
        por_linea = max((d.politicas.get(x, {}).get(m.code, "write") for x in lineas),
                        key=_ORDEN.__getitem__, default="write")
        if tope == "none":
            out[m.code] = Nivel("none", "role", propio, por_linea)
        elif m.familia and m.familia not in fam:
            out[m.code] = Nivel("none", "family", propio, por_linea)
        elif propio is not None:
            out[m.code] = Nivel(menor(propio, tope), "user", propio, por_linea)
        else:
            nivel = menor(por_linea, tope)
            out[m.code] = Nivel(nivel, "line" if nivel != tope else "role", None, por_linea)
    return out


def permisos(rol: str, modulos: dict[str, Nivel], ajustes: dict[str, bool]) -> dict[str, tuple[bool, str, bool | None]]:
    """Permisos finos: código -> (concedido, origen, ajuste). Sin acceso al módulo, ninguno vale."""
    out = {}
    for c in cap.CAPACIDADES:
        propio = ajustes.get(c.code)
        if rol == RoleCode.SUPER_ADMIN.value:
            out[c.code] = (True, "role", None)
            continue
        base = rol in c.por_defecto
        if rol in c.asignable_a and propio is not None:
            si, origen = propio, "user"
        else:
            si, origen = base, "role"
        if modulos.get(c.module, Nivel("none", "role")).level == "none":
            si = False
        out[c.code] = (si, origen, propio if rol in c.asignable_a else None)
    return out


@dataclass(frozen=True)
class Acceso:
    modulos: dict[str, Nivel]
    permisos: dict[str, tuple[bool, str, bool | None]]

    def puede(self, codigo: str) -> bool:
        return self.permisos.get(codigo, (False, "role", None))[0]


def access_date_in_lima() -> date:
    return datetime.now(timezone(timedelta(hours=-5), "America/Lima")).date()


def active_module_override():
    return UserModuleBlock.expires_on.is_(None) | (UserModuleBlock.expires_on >= access_date_in_lima())


def active_permission_override():
    return UserCapability.expires_on.is_(None) | (UserCapability.expires_on >= access_date_in_lima())


def de_persona(db: Session, user) -> Acceso:
    """`user`: id, organization_id y role. Se calcula una vez por sesión (una petición)."""
    cache = db.info.setdefault("accesos", {})
    clave = (user.id, user.role, access_date_in_lima())
    if clave not in cache:
        cache[clave] = _calcular_persona(db, user)
    return cache[clave]


def olvidar(db: Session) -> None:
    """Tras cambiar accesos en esta sesión."""
    db.info.pop("accesos", None)


def _calcular_persona(db: Session, user) -> Acceso:
    if user.role in AJUSTABLES:
        d = datos(db, user.organization_id)
        suyas = set(db.scalars(select(UserLine.line_id).where(UserLine.user_id == user.id)))
        ajustes = dict(db.execute(select(UserModuleBlock.module, UserModuleBlock.level).where(
            UserModuleBlock.user_id == user.id, active_module_override())).all())
        finos = dict(db.execute(select(UserCapability.capability, UserCapability.granted).where(
            UserCapability.user_id == user.id, active_permission_override())).all())
    else:
        d, suyas, ajustes, finos = Datos({}), set(), {}, {}
    mods = calcular(user.role, suyas, {k: v for k, v in ajustes.items() if k in POR_CODIGO}, d)
    return Acceso(mods, permisos(user.role, mods, finos))


def require_capacidad(codigo: str):
    """Deja pasar a quien tiene el permiso fino `codigo`."""
    from app.common.deps.auth import CurrentUser, get_current_user
    from app.common.deps.database import get_db

    assert codigo in cap.POR_CODIGO, codigo

    def dependency(
        current_user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)
    ) -> CurrentUser:
        if not de_persona(db, current_user).puede(codigo):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")
        return current_user

    return dependency
