"""Comprueba los tiempos del registro local de 33-P-11 sin mostrar sus datos."""

import argparse
import json
import sys
from decimal import Decimal, DecimalException, Inexact, localcontext
from pathlib import Path


def check_entry(entry: dict) -> bool:
    """Devuelve True si se pudo comprobar la resta y False si se justificó su ausencia."""
    fields = ("tiempoManualSegundos", "duracionSegundos", "ahorroSegundos")
    for key in fields:
        if key not in entry:
            raise ValueError(f"Falta el campo {key}.")
        value = entry[key]
        if value is None:
            continue
        if not isinstance(value, Decimal) or not value.is_finite():
            raise ValueError(f"{key} debe ser un número finito o null.")
        if key != "ahorroSegundos" and value < 0:
            raise ValueError(f"{key} no admite tiempos negativos.")

    manual, elapsed, saved = (entry[key] for key in fields)
    if saved is None:
        note = entry.get("limitaciones")
        if not isinstance(note, str) or not note.strip():
            raise ValueError("Explica en limitaciones por qué no se calculó ahorroSegundos.")
        return False
    if manual is None or elapsed is None:
        raise ValueError("Sin ambas mediciones, ahorroSegundos debe ser null.")
    with localcontext() as context:
        context.traps[Inexact] = True
        if saved != manual - elapsed:
            raise ValueError("ahorroSegundos no coincide con tiempoManualSegundos menos duracionSegundos.")
    return True


def unique_object(pairs: list[tuple[str, object]]) -> dict[str, object]:
    """Rechaza claves repetidas antes de que un valor oculte otra medición."""
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise ValueError("El registro contiene una clave repetida en un mismo objeto JSON.")
    return fields


def check_savings(path: Path) -> tuple[int, int]:
    with path.open(encoding="utf-8-sig") as source:
        data = json.load(
            source, object_pairs_hook=unique_object,
            parse_int=Decimal, parse_float=Decimal, parse_constant=Decimal,
        )

    tools = data.get("herramientas") if isinstance(data, dict) else None
    if not isinstance(tools, list):
        raise ValueError("Se requiere la lista herramientas.")
    verified = missing = 0
    for i, tool in enumerate(tools, 1):
        entries = tool.get("registros") if isinstance(tool, dict) else None
        if not isinstance(entries, list):
            raise ValueError(f"Herramienta {i} sin lista de registros.")
        for j, entry in enumerate(entries, 1):
            location = f"Herramienta {i}, registro {j}"
            if not isinstance(entry, dict):
                raise ValueError(f"{location}. Se esperaba un objeto.")
            try:
                if check_entry(entry):
                    verified += 1
                else:
                    missing += 1
            except ValueError as error:
                raise ValueError(f"{location}. {error}") from None
            except DecimalException:
                raise ValueError(f"{location}. No se pudo calcular la diferencia exacta.") from None
    return verified, missing


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("registro", type=Path, help="Copia local de la plantilla con las mediciones")
    args = parser.parse_args()
    try:
        verified, missing = check_savings(args.registro)
    except (OSError, UnicodeError, json.JSONDecodeError, DecimalException, RecursionError):
        print("No se pudo leer el registro como JSON en UTF-8.", file=sys.stderr)
        return 1
    except ValueError as error:
        print(error, file=sys.stderr)
        return 1
    if verified or missing:
        print(f"Cálculos comprobados: {verified}. Registros sin cálculo con motivo: {missing}.")
    else:
        print("Sin registros. No se comprobó ningún ahorro.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
