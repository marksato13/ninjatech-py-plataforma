"""Cómo se llega a lo que cuelga de un cliente sin salir de la organización.

`client_sites`, `client_contacts` y `client_services` no llevan
`organization_id`: el tenant se deriva siempre por su cliente. Antes cada
router tenía su propia copia de estas comprobaciones; ahora es el único camino.

Lo ajeno responde 404 y no 403: un 403 confirmaría que el registro existe.
"""

from __future__ import annotations

from typing import TypeVar

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models.client import Client

Hijo = TypeVar("Hijo")


def cliente_de_mi_org(db: Session, client_id: int, org_id: int) -> Client:
    cliente = db.get(Client, client_id)
    if not cliente or cliente.organization_id != org_id:
        raise HTTPException(status_code=404, detail="Cliente no encontrado")
    return cliente


def hijo_de_mi_org(db: Session, modelo: type[Hijo], item_id: int, org_id: int, detalle: str) -> Hijo:
    """Un registro con `client_id`, solo si su cliente es de la organización."""
    item = db.scalar(
        select(modelo)
        .join(Client, Client.id == modelo.client_id)  # type: ignore[attr-defined]
        .where(modelo.id == item_id, Client.organization_id == org_id)  # type: ignore[attr-defined]
    )
    if item is None:
        raise HTTPException(status_code=404, detail=detalle)
    return item


def exigir_texto(campos: dict, *nombres: str) -> None:
    """Un campo obligatorio no se puede vaciar ni mandar a null.

    Sin esto, `{"name": null}` llegaba a la base y respondía 500 por la
    restricción NOT NULL. Se valida aquí y no en el esquema para no cambiar
    el contrato OpenAPI.
    """
    for nombre in nombres:
        if nombre in campos and not (campos[nombre] or "").strip():
            raise HTTPException(
                status_code=422,
                detail=f"El campo «{nombre}» es obligatorio.",
            )
