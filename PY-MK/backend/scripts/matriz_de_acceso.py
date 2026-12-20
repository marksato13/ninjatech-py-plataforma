"""Genera la matriz de acceso por rol a partir de las rutas reales de la API (T-31).

Lee cada ruta de `app.routes` y recorre sus dependencias para saber qué pide:

    público        no exige sesión
    sesión         cualquier usuario con sesión (`get_current_user`); la ruta
                   decide dentro qué ve cada uno
    sesión o no    `get_current_user_optional`: responde distinto con o sin sesión
    roles          `require_roles(...)`: solo esos roles; el resto recibe 403

Añade el módulo que exige la ruta (`app/core/modulos.py`), que puede apagarse
por persona o por línea.

Lo que esta tabla NO puede saber leyendo el código es si cada consulta filtra
por organización y por cliente. Eso lo vigilan las pruebas
`test_fuga_multitenant_*`, `test_ajeno_da_404.py`, `test_alcance_por_cliente.py`
y `test_filtro_por_linea.py`, enlazadas desde la guía.

Uso, desde PY-MK/backend:
    PYTHONPATH=. python scripts/matriz_de_acceso.py            # reescribe la guía
    PYTHONPATH=. python scripts/matriz_de_acceso.py --check    # solo comprueba

No abre conexiones: construye el objeto FastAPI como `exportar_openapi.py`.
"""

from __future__ import annotations

import argparse
import os
import sys
from collections import defaultdict
from pathlib import Path

os.environ.setdefault("JWT_SECRET_KEY", "solo-para-generar-la-matriz")
os.environ.setdefault("SEED_ON_STARTUP", "false")
os.environ.setdefault("APP_ENV", "development")

from app.core.features import CAPSULAS  # noqa: E402

os.environ["CAPSULAS_ACTIVAS"] = ",".join(sorted(CAPSULAS))

from fastapi.routing import APIRoute  # noqa: E402

from app.common.deps.auth import get_current_user, get_current_user_optional  # noqa: E402
from app.core.modulos import modulo_de  # noqa: E402
from app.db.models.enums import RoleCode  # noqa: E402
from app.main import app  # noqa: E402

DESTINO = Path(__file__).resolve().parents[3] / "DOCUMENTOS" / "GUIAS" / "matriz-de-acceso-por-rol.md"
ORDEN = [r.value for r in RoleCode]
CORTO = {
    "super_admin": "SA", "admin": "AD", "collaborator": "CO", "client": "CL", "partner": "PA",
}


def _roles_de(call) -> tuple[str, ...] | None:
    """Los roles de una dependencia creada con `require_roles`, leídos de su closure."""
    if getattr(call, "__qualname__", "") != "require_roles.<locals>.dependency":
        return None
    for celda in call.__closure__ or ():
        valor = celda.cell_contents
        if isinstance(valor, tuple) and all(isinstance(v, str) for v in valor):
            return valor
    return None


def _operaciones():
    """(path, methods, dependant) de cada ruta HTTP, también las de routers incluidos.

    Desde FastAPI 0.16x los routers incluidos llegan envueltos y se aplanan con
    `effective_route_contexts()`, el mismo camino que usa el esquema OpenAPI.
    """
    for route in app.routes:
        if isinstance(route, APIRoute):
            yield route.path, route.methods, route.dependant
        elif hasattr(route, "effective_route_contexts"):
            for ctx in route.effective_route_contexts():
                if ctx.dependant is not None and ctx.methods:
                    yield ctx.path, ctx.methods, ctx.dependant


def _acceso(dependant) -> tuple[str, tuple[str, ...]]:
    roles: set[str] | None = None
    sesion = opcional = False
    pendientes = [dependant]
    while pendientes:
        dep = pendientes.pop()
        call = dep.call
        encontrados = _roles_de(call)
        if encontrados is not None:
            roles = set(encontrados) if roles is None else roles & set(encontrados)
        if call is get_current_user:
            sesion = True
        if call is get_current_user_optional:
            opcional = True
        pendientes.extend(dep.dependencies)
    if roles is not None:
        return "roles", tuple(r for r in ORDEN if r in roles)
    if sesion:
        return "sesión", ()
    if opcional:
        return "sesión o no", ()
    return "público", ()


def _celda(tipo: str, roles: tuple[str, ...], rol: str) -> str:
    if tipo == "roles":
        return "✅" if rol in roles else "—"
    if tipo == "público":
        return "🌐"
    return "🔑"


def generar() -> str:
    por_modulo: dict[str, list[tuple[str, str, str, tuple[str, ...]]]] = defaultdict(list)
    vistas = set()
    for path, methods, dependant in _operaciones():
        for metodo in sorted(set(methods) - {"HEAD", "OPTIONS"}):
            if (metodo, path) in vistas:
                continue
            vistas.add((metodo, path))
            tipo, roles = _acceso(dependant)
            modulo = modulo_de(metodo, path) or "(sin módulo)"
            por_modulo[modulo].append((metodo, path, tipo, roles))

    total = sum(len(v) for v in por_modulo.values())
    publicas = sorted((m, p) for filas in por_modulo.values() for m, p, t, _ in filas if t == "público")
    cabecera = " | ".join(CORTO.get(r, r) for r in ORDEN)
    lineas = [
        "# Matriz de acceso por rol",
        "",
        "<!-- Generado por PY-MK/backend/scripts/matriz_de_acceso.py. No editar a mano. -->",
        "",
        f"**{total} operaciones** de la API, leídas de las rutas reales. Para regenerarla, desde `PY-MK/backend`:"
        " `PYTHONPATH=. python scripts/matriz_de_acceso.py`.",
        "",
        "## Cómo leerla",
        "",
        "| Marca | Significa |",
        "| --- | --- |",
        "| ✅ | El rol pasa `require_roles`. Aun así, la ruta filtra por organización y por cliente. |",
        "| — | El rol recibe 403. |",
        "| 🔑 | Cualquier usuario con sesión; la propia ruta decide qué ve cada rol. |",
        "| 🌐 | Pública, sin sesión. |",
        "",
        f"Roles: {', '.join(f'**{CORTO.get(r, r)}** `{r}`' for r in ORDEN)}.",
        "",
        "Además del rol, cada módulo puede apagarse por persona o por línea "
        "([guía de accesos](accesos-por-persona-y-linea.md)). Un módulo apagado devuelve 403 aunque el rol pase.",
        "",
        "## Lo que esta tabla no puede ver",
        "",
        "Si cada consulta se limita a la organización y a los clientes del usuario no se deduce de la firma de la ruta. "
        "Lo vigilan estas pruebas, que fallan si una ruta deja ver datos ajenos:",
        "",
        "- `test_fuga_multitenant_clientes.py` y `test_fuga_multitenant_equipos_hallazgos.py`: otra organización da 404.",
        "- `test_ajeno_da_404.py`: lo ajeno nunca responde 403, para no confirmar que existe.",
        "- `test_alcance_por_cliente.py`: el colaborador solo ve los clientes con trabajo asignado.",
        "- `test_filtro_por_linea.py`: toda tabla tiene una regla de línea; una tabla nueva sin regla rompe la prueba.",
        "",
        "## Rutas públicas",
        "",
    ]
    lineas += [f"- `{m} {p}`" for m, p in publicas] or ["Ninguna."]
    lineas += ["", "## Por módulo", ""]
    for modulo in sorted(por_modulo, key=lambda m: (m == "(sin módulo)", m)):
        filas = sorted(por_modulo[modulo], key=lambda f: (f[1], f[0]))
        lineas += [f"### {modulo}", "", f"| Método | Ruta | {cabecera} |", "| --- | --- |" + " :-: |" * len(ORDEN)]
        for metodo, ruta, tipo, roles in filas:
            celdas = " | ".join(_celda(tipo, roles, r) for r in ORDEN)
            lineas.append(f"| {metodo} | `{ruta}` | {celdas} |")
        lineas.append("")
    return "\n".join(lineas)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="Solo comprueba que la guía esté al día")
    args = parser.parse_args()
    contenido = generar()
    if args.check:
        actual = DESTINO.read_text(encoding="utf-8") if DESTINO.exists() else ""
        if actual != contenido:
            print(f"La matriz no está al día. Regenera {DESTINO.name}.", file=sys.stderr)
            return 1
        print("Matriz al día.")
        return 0
    DESTINO.write_text(contenido, encoding="utf-8")
    print(f"Escrita {DESTINO}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
