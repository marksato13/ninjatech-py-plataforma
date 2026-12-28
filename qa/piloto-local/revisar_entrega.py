"""Revisa una copia estable del ejercicio sin importar ni ejecutar la entrega."""

import argparse
import stat
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent / "base"


def _datos(ruta: Path):
    datos = ruta.lstat()
    if stat.S_ISLNK(datos.st_mode) or (
        getattr(datos, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    ):
        raise ValueError("No se admiten enlaces ni puntos de reanálisis.")
    return datos


def revisar(copia: Path) -> None:
    if not stat.S_ISDIR(_datos(copia).st_mode):
        raise ValueError("Se necesita una carpeta.")
    if {entrada.name for entrada in copia.iterdir()} != {"TAREA.md", "resumen.py"}:
        raise ValueError("La carpeta debe contener solo TAREA.md y resumen.py.")

    for nombre in ("TAREA.md", "resumen.py"):
        datos = _datos(copia / nombre)
        if not stat.S_ISREG(datos.st_mode) or datos.st_nlink != 1:
            raise ValueError(f"{nombre} debe ser un archivo regular sin enlaces duros.")

    original = (BASE / "TAREA.md").read_bytes()
    with (copia / "TAREA.md").open("rb") as archivo:
        if archivo.read(len(original) + 1) != original:
            raise ValueError("TAREA.md difiere del original.")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("copia", type=Path, help="Carpeta de trabajo del agente ya detenido")
    args = parser.parse_args()
    try:
        revisar(args.copia)
    except ValueError as error:
        print(f"Entrega rechazada. {error}", file=sys.stderr)
        return 1
    except OSError:
        print("No se pudo comprobar la copia o el original.", file=sys.stderr)
        return 1
    print("Alcance correcto. Falta revisar el código y probarlo en aislamiento.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
