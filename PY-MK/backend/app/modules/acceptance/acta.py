"""Acta de conformidad (35-P-06): un documento del proyecto, interno y en borrador.

Sale de lo que el cliente ya aprobó. Lo que la plataforma no sabe queda como
«[por completar]» y lo escribe el equipo antes de publicarla.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.time_utils import utcnow
from app.db.models.acceptance_case import AcceptanceCase
from app.db.models.client import Client
from app.db.models.doc_type import DocType
from app.db.models.enums import DocScope, DocStatus, DocVisibility
from app.db.models.project import Project
from app.db.models.project_doc import ProjectDoc
from app.db.models.requirement_version import RequirementVersion

TIPO = "Acta de conformidad"
PENDIENTE = "[por completar]"
MAX_TEXTO = 4000  # project_docs.preview_md


def fecha_lima(d: datetime | None) -> str:
    """Día de Lima (UTC-5 todo el año)."""
    return (d - timedelta(hours=5)).strftime("%d/%m/%Y") if d else PENDIENTE


def tipo_de_acta(db: Session, nombre: str = TIPO) -> DocType:
    """El tipo se crea la primera vez: producción no vuelve a sembrar el catálogo."""
    consulta = select(DocType).where(DocType.name == nombre)
    tipo = db.scalar(consulta)
    if tipo is None:
        try:
            with db.begin_nested():
                tipo = DocType(name=nombre, scope=DocScope.BOTH, is_active=True)
                db.add(tipo)
        except IntegrityError:
            tipo = db.scalar(consulta)
    return tipo


def acta_vigente(db: Session, project_id: int, tipo_id: int) -> ProjectDoc | None:
    return db.scalar(select(ProjectDoc).where(
        ProjectDoc.project_id == project_id, ProjectDoc.doc_type_id == tipo_id, ProjectDoc.enabled.is_(True),
    ))


def texto_del_acta(db: Session, p: Project, casos: list[AcceptanceCase]) -> str:
    cliente = db.get(Client, p.client_id) if p.client_id else None
    version = db.scalar(
        select(RequirementVersion)
        .where(RequirementVersion.project_id == p.id, RequirementVersion.status == "aprobado")
        .order_by(RequirementVersion.number.desc()).limit(1)
    )
    requisitos = (f"versión {version.number}, aprobada el {fecha_lima(version.decided_at)}"
                  if version else "sin versión aprobada en la plataforma")
    cabeza = (
        f"# Acta de conformidad: {p.name}\n\n"
        f"Cliente: {cliente.company_name if cliente else PENDIENTE}\n"
        "Proveedor: Ninja Tech\n"
        f"Fecha de preparación: {fecha_lima(utcnow())}\n"
        f"Requisitos: {requisitos}\n\n"
        "## Entregables recibidos\n\n"
        f"{PENDIENTE}\n\n"
        "## Pruebas de aceptación\n\n"
        f"Casos aprobados por el cliente: {len(casos)} de {len(casos)}.\n\n"
    )
    pie = (
        "\n\n## Pendientes aceptados\n\n"
        f"{PENDIENTE}\n\n"
        "## Garantía y soporte\n\n"
        f"Inicio: {PENDIENTE}\n\n"
        "## Declaración\n\n"
        "Al aprobar este documento, el cliente declara que recibió lo indicado y que las pruebas de "
        "aceptación de esta acta quedaron aprobadas, con los pendientes anotados arriba."
    )
    lineas = [f"{n}. {' '.join(c.title.split())} (aprobado el {fecha_lima(c.decided_at)})"
              for n, c in enumerate(casos, 1)]
    # Si no caben todos, se dice cuántos faltan: nunca se corta en silencio.
    libre = MAX_TEXTO - len(cabeza) - len(pie) - 80
    visibles = lineas
    while visibles and len("\n".join(visibles)) > libre:
        visibles = visibles[:-1]
    cuerpo = "\n".join(visibles)
    if len(visibles) < len(lineas):
        cuerpo += f"\nY {len(lineas) - len(visibles)} casos más, en las pruebas de aceptación del proyecto."
    return cabeza + cuerpo + pie


def crear_acta(db: Session, p: Project, casos: list[AcceptanceCase], tipo: DocType, user_id: int) -> ProjectDoc:
    doc = ProjectDoc(
        project_id=p.id, doc_type_id=tipo.id, title=f"Acta de conformidad: {p.name}"[:160],
        summary="Generada desde las pruebas de aceptación. Revísala antes de publicarla.",
        preview_md=texto_del_acta(db, p, casos),
        visibility=DocVisibility.INTERNAL, status=DocStatus.DRAFT, enabled=True,
        created_by=user_id, updated_by=user_id,
    )
    db.add(doc)
    db.flush()
    return doc
