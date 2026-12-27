"""Hora de Lima en los informes que recibe el cliente.

La base guarda UTC sin zona (`utcnow`). El cliente lee la hora de Lima, que es UTC−5
todo el año, y el informe lo dice para que nadie la confunda con otra zona.
"""

from datetime import datetime, timedelta

from app.core.time_utils import utcnow

_DESFASE = timedelta(hours=5)


def ahora_en_lima() -> datetime:
    """La hora actual en Lima, sin zona."""
    return utcnow() - _DESFASE


def en_lima(instante: datetime) -> datetime:
    """Un instante guardado en UTC sin zona, pasado a la hora de Lima."""
    return instante - _DESFASE


def generado_en_lima() -> str:
    """Texto de la fecha de generación: «25/12/2026 22:30 (hora de Lima)»."""
    return f"{ahora_en_lima():%d/%m/%Y %H:%M} (hora de Lima)"
