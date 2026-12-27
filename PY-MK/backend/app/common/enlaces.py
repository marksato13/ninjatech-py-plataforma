"""Comprobación común de los enlaces que escribe una persona y otra abre."""

from __future__ import annotations

from urllib.parse import urlsplit

from fastapi import HTTPException


def enlace_web(valor: str | None, anterior: str | None = None, *, obligatorio: bool = False) -> str | None:
    """Un enlace que el navegador puede abrir; vacío cuenta como sin enlace.

    `anterior` es lo ya guardado: si no cambia se conserva, para que un dato antiguo o una
    ruta interna de la plataforma no impida guardar el resto de la ficha.
    """
    if not valor and not obligatorio:
        return None
    if valor and valor == anterior:
        return valor
    try:
        partes = urlsplit(valor or "")
        valido = partes.scheme in ("http", "https") and bool(partes.hostname) and not any(c.isspace() for c in valor)
    except ValueError:
        valido = False
    if not valido:
        raise HTTPException(status_code=422, detail="El enlace debe empezar por https:// o http:// y no llevar espacios")
    return valor
