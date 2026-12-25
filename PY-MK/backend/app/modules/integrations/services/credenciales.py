"""Credenciales de las consolas, cifradas en la base de datos.

La clave vive solo en el servidor (CREDENTIALS_KEYS). Sin ella no se guarda
nada: nunca se cae a texto plano. Con varias claves separadas por comas, la
primera cifra y todas descifran, para poder rotarlas.
"""

import json

from cryptography.fernet import Fernet, InvalidToken, MultiFernet

from app.core.config import settings


class CredencialesNoDisponibles(Exception):
    """Falta la clave del servidor, no es válida o no es la que cifró el dato."""


def _cifrador() -> MultiFernet:
    claves = [clave.strip() for clave in settings.credentials_keys.split(",") if clave.strip()]
    try:
        return MultiFernet([Fernet(clave) for clave in claves])
    except ValueError:
        # `from None`: el error original no debe llevar la clave al registro.
        raise CredencialesNoDisponibles from None


def cifrar(integration_id: int, usuario: str | None, secreto: str) -> str:
    # El id va dentro del cifrado: copiado a otra consola, el dato no sirve.
    dato = json.dumps({"id": integration_id, "usuario": usuario, "secreto": secreto})
    return _cifrador().encrypt(dato.encode()).decode()


def descifrar(integration_id: int, cifrado: str) -> tuple[str | None, str]:
    """Usuario y secreto. Solo para el conector: ninguna ruta los devuelve."""
    try:
        dato = json.loads(_cifrador().decrypt(cifrado.encode()))
    except InvalidToken:
        raise CredencialesNoDisponibles from None
    if dato["id"] != integration_id:
        raise CredencialesNoDisponibles
    return dato["usuario"], dato["secreto"]
