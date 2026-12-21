"""Ensayo de selección y reversión de dos versiones de staging, sin ejecutar Docker.

Desde PY-MK/infra, preparar versiones.json con dos objetos, «anterior» y
«candidata». Cada uno declara «sha» (commit completo), «esquema» (revisión
Alembic), «backend» y «frontend» (repositorio@sha256:<64 hex>). Usar
--local solo en un ensayo aislado para aceptar también identificadores
de imágenes locales con el formato sha256:<64 hex>.

    python -B ensayos/versiones.py versiones.json
    python -B ensayos/versiones.py versiones.json --huella HEX --seleccionar anterior
    python -B ensayos/versiones.py versiones.json --huella HEX --seleccionar candidata
    python -B ensayos/versiones.py versiones.json --huella HEX --seleccionar reversion

Sustituir HEX por el valor de «sha256_archivo» de la primera ejecución para
detectar cambios entre pasos. Cada selección emite solo las dos asignaciones
para Compose. La reversión reutiliza las referencias iniciales. El ensayo
comprueba las declaraciones del archivo. La procedencia de las imágenes,
el esquema efectivo y la salud de los servicios se verifican por separado.
"""

import argparse
import hashlib
import json
import re
from pathlib import Path


_HOST_LABEL = r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?"
_REGISTRY = rf"{_HOST_LABEL}(?:\.{_HOST_LABEL})*(?::[0-9]{{1,5}})?"
_PART = r"[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*"
_DIGEST = r"sha256:[a-f0-9]{64}"
_IMAGE = re.compile(rf"(?:{_REGISTRY}/)?{_PART}(?:/{_PART})*@{_DIGEST}")
_SERVICES = ("backend", "frontend")
_STEPS = {"anterior": "anterior", "candidata": "candidata", "reversion": "anterior"}


def unique_object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("El archivo contiene campos duplicados.")
    return result


def validate_manifest(data: bytes, *, local: bool = False) -> dict:
    """Valida las dos versiones antes de permitir cualquier selección."""
    try:
        versions = json.loads(data.decode("utf-8-sig"), object_pairs_hook=unique_object)
    except (UnicodeDecodeError, json.JSONDecodeError, RecursionError) as error:
        raise ValueError("Se requiere un archivo JSON válido en UTF-8.") from error
    if not isinstance(versions, dict) or set(versions) != {"anterior", "candidata"}:
        raise ValueError("Se requieren exactamente las versiones anterior y candidata.")
    for name, version in versions.items():
        fields = {"sha", "esquema", *_SERVICES}
        if not isinstance(version, dict) or set(version) != fields:
            raise ValueError(f"Campos incompletos o desconocidos en la versión {name}.")
        if not all(isinstance(value, str) for value in version.values()):
            raise ValueError(f"Todos los campos de la versión {name} deben ser texto.")
        sha = version["sha"]
        if not re.fullmatch(r"[0-9a-f]{40}", sha) or sha == "0" * 40:
            raise ValueError(f"SHA de commit inválido en la versión {name}.")
        if not re.fullmatch(r"[A-Za-z0-9_-]+", version["esquema"]):
            raise ValueError(f"Revisión de esquema inválida en la versión {name}.")
        for service in _SERVICES:
            image = version[service]
            if not _IMAGE.fullmatch(image) and not (local and re.fullmatch(_DIGEST, image)):
                raise ValueError(f"Se requiere una imagen por digest para {service} en {name}.")

    previous, candidate = versions["anterior"], versions["candidata"]
    if previous["esquema"] != candidate["esquema"]:
        raise ValueError("Esquemas distintos. La reversión requiere revisar las migraciones.")
    if all(previous[key].split("@")[-1] == candidate[key].split("@")[-1] for key in _SERVICES):
        raise ValueError("Ambas versiones usan los mismos digests. No hay cambio que revertir.")
    return versions


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
        allow_abbrev=False,
    )
    parser.add_argument("archivo", type=Path, help="Manifiesto JSON de las dos versiones.")
    parser.add_argument("--local", action="store_true", help="Permitir IDs locales en QA aislado.")
    parser.add_argument("--huella", help="SHA-256 esperado del archivo de versiones.")
    parser.add_argument("--seleccionar", choices=_STEPS, help="Emitir solo las variables de este paso.")
    args = parser.parse_args()
    try:
        data = args.archivo.read_bytes()
        checksum = hashlib.sha256(data).hexdigest()
        if args.huella is not None and args.huella != checksum:
            raise ValueError("La huella del archivo de versiones no coincide.")
        versions = validate_manifest(data, local=args.local)
    except OSError:
        parser.error("No se pudo leer el archivo de versiones.")
    except ValueError as error:
        parser.error(str(error))

    if args.seleccionar:
        version = versions[_STEPS[args.seleccionar]]
        for service in _SERVICES:
            print(f"STAGING_{service.upper()}_IMAGE={version[service]}")
    else:
        plan = {step: versions[name] for step, name in _STEPS.items()}
        print(json.dumps({"sha256_archivo": checksum, **plan}, indent=2))


if __name__ == "__main__":
    main()
