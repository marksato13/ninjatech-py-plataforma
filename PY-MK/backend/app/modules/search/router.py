"""Buscador general (D-41).

    GET /search?q=texto    clientes, proyectos, tickets, órdenes y cotizaciones que
                           la persona ya puede abrir (equipo y cliente)

Las reglas están en `service.py`.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.search import service
from app.modules.search.schemas import SearchResponse

router = APIRouter(prefix="/search", tags=["search"])


@router.get("", response_model=SearchResponse)
def search(
    q: Annotated[str, Query(min_length=2, max_length=100)],
    current_user: CurrentUser = Depends(require_roles(
        RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value, RoleCode.CLIENT.value)),
    db: Session = Depends(get_db),
) -> SearchResponse:
    return SearchResponse(results=service.buscar(db, current_user, q))
