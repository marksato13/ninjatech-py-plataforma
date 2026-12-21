"""Validación en memoria de versiones declaradas y selección de imágenes por digest."""

import json
import re


_LABEL = r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?"
_REGISTRY = rf"{_LABEL}(?:\.{_LABEL})*(?::(?P<port>[0-9]{{1,5}}))?"
_PART = r"[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*"
_DIGEST = r"sha256:[a-f0-9]{64}"
_IMAGE = re.compile(rf"(?:{_REGISTRY}/)?{_PART}(?:/{_PART})*@{_DIGEST}")
_SERVICES = ("backend", "frontend")
_STEPS = {"anterior": "anterior", "candidata": "candidata", "reversion": "anterior"}


def _unique_object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("El manifiesto contiene campos duplicados.")
    return result


def _valid_image(image: str, *, local: bool) -> bool:
    if local is True and re.fullmatch(_DIGEST, image):
        return True
    if len(image.partition("@")[0]) > 255:
        return False
    match = _IMAGE.fullmatch(image)
    if not match:
        return False
    port = match.group("port")
    return port is None or 1 <= int(port) <= 65535


def validate_manifest(data: bytes, *, local: bool = False) -> dict[str, dict[str, str]]:
    """Exige dos versiones con el mismo esquema declarado y algún digest distinto."""
    try:
        versions = json.loads(data.decode("utf-8-sig"), object_pairs_hook=_unique_object)
    except (UnicodeDecodeError, json.JSONDecodeError, RecursionError) as error:
        raise ValueError("Se requiere un manifiesto JSON válido en UTF-8.") from error
    if not isinstance(versions, dict) or set(versions) != {"anterior", "candidata"}:
        raise ValueError("Se requieren exactamente las versiones anterior y candidata.")

    for name, version in versions.items():
        if not isinstance(version, dict) or set(version) != {"sha", "esquema", *_SERVICES}:
            raise ValueError(f"Campos incompletos o desconocidos en la versión {name}.")
        if not all(isinstance(value, str) for value in version.values()):
            raise ValueError(f"Todos los campos de la versión {name} deben ser texto.")
        sha = version["sha"]
        if not re.fullmatch(r"[0-9a-f]{40}", sha) or sha == "0" * 40:
            raise ValueError(f"SHA de commit inválido en la versión {name}.")
        if not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_-]*", version["esquema"]):
            raise ValueError(f"Revisión de esquema inválida en la versión {name}.")
        for service in _SERVICES:
            if not _valid_image(version[service], local=local):
                raise ValueError(f"Se requiere una imagen por digest para {service} en {name}.")

    previous, candidate = versions["anterior"], versions["candidata"]
    if previous["esquema"] != candidate["esquema"]:
        raise ValueError("Las versiones declaran esquemas distintos.")
    if all(
        previous[key].rpartition("@")[2] == candidate[key].rpartition("@")[2]
        for key in _SERVICES
    ):
        raise ValueError("Ambas versiones usan los mismos digests.")
    return versions


def select_images(data: bytes, step: str, *, local: bool = False) -> dict[str, str]:
    """Selecciona el par de imágenes del paso. La reversión reutiliza el par anterior."""
    if step not in _STEPS:
        raise ValueError("Paso de selección desconocido.")
    version = validate_manifest(data, local=local)[_STEPS[step]]
    return {f"STAGING_{service.upper()}_IMAGE": version[service] for service in _SERVICES}
