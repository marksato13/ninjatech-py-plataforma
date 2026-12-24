"""Un módulo no toma piezas del router de otro ni usa sus nombres privados.

Lo compartido vive en `app/common/` o en un archivo público del módulo que lo define.
Así se puede cambiar un router sin romper a quien lo importaba sin saberlo.
"""

import ast
from pathlib import Path

MODULOS = Path(__file__).resolve().parents[1] / "app" / "modules"


def _cruces():
    for archivo in MODULOS.rglob("*.py"):
        propio = archivo.relative_to(MODULOS).parts[0]
        for nodo in ast.walk(ast.parse(archivo.read_text(encoding="utf-8"))):
            if not isinstance(nodo, ast.ImportFrom) or nodo.level or not (nodo.module or "").startswith("app.modules."):
                continue
            partes = nodo.module.split(".")[2:]
            if partes[0] != propio:
                yield archivo.relative_to(MODULOS).as_posix(), partes, [a.name for a in nodo.names]


def test_ningun_modulo_importa_el_router_de_otro():
    malos = [(a, ".".join(p)) for a, p, _ in _cruces() if {"router", "routers"} & set(p[1:])]
    assert malos == []


def test_ningun_modulo_importa_nombres_privados_de_otro():
    malos = [(a, ".".join(p), n) for a, p, nombres in _cruces() for n in nombres if n.startswith("_")]
    assert malos == []
