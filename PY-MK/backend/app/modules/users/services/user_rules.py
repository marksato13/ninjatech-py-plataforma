"""Qué admite la ficha de una cuenta. Todo rechazo explica el motivo."""

from __future__ import annotations

import re

from fastapi import HTTPException, status

from app.db.models.user import User

_CORREO = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
_TEXTOS = {"full_name": "El nombre", "email": "El correo", "job_title": "El cargo"}


def _rechaza(motivo: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, motivo)


def comprobar_ficha(datos: dict) -> None:
    """Solo mira los campos que llegan."""
    if "full_name" in datos and not datos["full_name"]:
        raise _rechaza("Escribe el nombre completo.")
    for campo, nombre in _TEXTOS.items():
        maximo = User.__table__.c[campo].type.length
        if len(datos.get(campo) or "") > maximo:
            raise _rechaza(f"{nombre} admite hasta {maximo} caracteres.")
    if "email" in datos and not _CORREO.fullmatch(datos["email"]):
        raise _rechaza("Escribe un correo válido.")