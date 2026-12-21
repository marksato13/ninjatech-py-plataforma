"""Genera un visor local con las rutas y relaciones que declara el código.

Desde PY-MK/backend, ejecutar python -m scripts.mapa_sistema DESTINO.html.
La exportación es para uso interno. No se consulta una base de datos.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

from starlette.routing import compile_path

os.environ["SEED_ON_STARTUP"] = "false"
os.environ["APP_ENV"] = "testing"
os.environ["DATABASE_URL"] = "sqlite://"
os.environ["REDIS_URL"] = ""

from app.core.features import CAPSULAS  # noqa: E402

os.environ["CAPSULAS_ACTIVAS"] = ",".join(sorted(CAPSULAS))

from app.db.base import Base  # noqa: E402
from app.main import app  # noqa: E402
from scripts.matriz_de_acceso import _acceso, _operaciones  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]


def collect() -> dict:
    pages = []
    frontend = ROOT / "PY-MK/frontend/src/app"
    for page in sorted(frontend.rglob("page.tsx")):
        route = page.parent.relative_to(frontend)
        url = "/" + "/".join(p for p in route.parts if not p.startswith("("))
        pages.append([url, str(page.relative_to(ROOT).as_posix())])

    # OpenAPI publica {system_id} incluso si la ruta declara {system_id:int}.
    permissions = {
        f"{method} {compile_path(path)[1]}": _acceso(deps)
        for path, methods, deps in _operaciones()
        for method in methods
    }
    endpoints = []
    for path, operations in app.openapi()["paths"].items():
        for method, description in operations.items():
            if method not in {"get", "post", "patch", "put", "delete", "options", "head"}:
                continue
            tags = description.get("tags", [])
            route = method.upper() + " " + path
            access, roles = permissions[route]
            endpoints.append([route, " · ".join(tags), access, roles])

    tables = {}
    for name, table in sorted(Base.metadata.tables.items()):
        tables[name] = {
            "fields": [column.name for column in table.columns],
            "relations": sorted(
                [key.parent.name, key.column.table.name, key.column.name]
                for key in table.foreign_keys
            ),
        }
    return {"pages": pages, "api": endpoints, "tables": tables}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    target = parser.parse_args().output
    if target.suffix.lower() != ".html":
        parser.error("El destino debe ser un HTML.")
    data = collect()
    template = Path(__file__).with_name("mapa_sistema.html").read_text(encoding="utf-8")
    payload = json.dumps(data, ensure_ascii=False).replace("<", r"\u003c")
    target.write_text(template.replace("/*DATOS*/", payload), encoding="utf-8")
    print(len(data["pages"]), "páginas,", len(data["api"]), "operaciones HTTP,",
          len(data["tables"]), "tablas,", sum(len(t["relations"]) for t in data["tables"].values()), "relaciones")


if __name__ == "__main__":
    main()
