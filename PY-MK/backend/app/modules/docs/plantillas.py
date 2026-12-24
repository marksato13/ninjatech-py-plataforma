"""Documentos desde plantilla (35-P-06): propuesta, alcance, acta de inicio y cotización.

Salen de los datos del proyecto, en borrador e internos. Lo que la plataforma no
sabe queda como «[por completar]». El acta de conformidad está en `acceptance`.

Propuesta y cotización llevan montos: el colaborador no las ve (como los hitos de pago).
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.time_utils import utcnow
from app.db.models.client import Client
from app.db.models.enums import DocStatus, DocVisibility
from app.db.models.payment_milestone import PaymentMilestone
from app.db.models.project import Project
from app.db.models.project_doc import ProjectDoc
from app.db.models.project_member import ProjectMember
from app.db.models.requirement_version import RequirementItem, RequirementVersion
from app.db.models.user import User
from app.modules.acceptance.acta import MAX_TEXTO, PENDIENTE, fecha_lima

TITULOS = {
    "propuesta": "Propuesta comercial",
    "alcance": "Alcance del proyecto",
    "acta_inicio": "Acta de inicio",
    "cotizacion": "Cotización del proyecto",
}
COMERCIALES = ("propuesta", "cotizacion")
TIPOS_COMERCIALES = frozenset(TITULOS[c] for c in COMERCIALES)
_CLASES = (("funcional", "Funcionales"), ("no_funcional", "No funcionales"),
           ("regla", "Reglas"), ("fuera", "Fuera del alcance"))


class FaltaDato(Exception):
    """No hay de dónde sacar el documento todavía."""


def _linea(texto: str) -> str:
    return " ".join(texto.split())


def _dia(d: date | None) -> str:
    return d.strftime("%d/%m/%Y") if d else PENDIENTE


def _monto(valor: Decimal, moneda: str) -> str:
    return f"{moneda} {valor:,.2f}"


def _cabe(cabeza: str, lineas: list[str], pie: str, resto: str) -> str:
    """Une las partes sin pasar del máximo. Si algo no cabe, dice cuánto falta."""
    libre = MAX_TEXTO - len(cabeza) - len(pie) - 120
    visibles = list(lineas)
    while visibles and len("\n".join(visibles)) > libre:
        visibles.pop()
    faltan = sum(x.startswith("- ") for x in lineas) - sum(x.startswith("- ") for x in visibles)
    while visibles and not visibles[-1].startswith("- "):
        visibles.pop()  # un título sin nada debajo
    cuerpo = "\n".join(visibles) or PENDIENTE
    if faltan:
        cuerpo += f"\nY {faltan} {resto}."
    return cabeza + cuerpo + pie


def _cabeza(db: Session, p: Project, titulo: str) -> str:
    cliente = db.get(Client, p.client_id) if p.client_id else None
    return (f"# {titulo}: {p.name}\n\n"
            f"Cliente: {cliente.company_name if cliente else PENDIENTE}\n"
            "Proveedor: Ninja Tech\n"
            f"Fecha de preparación: {fecha_lima(utcnow())}\n")


def _aprobada(db: Session, p: Project) -> RequirementVersion | None:
    return db.scalar(select(RequirementVersion).where(
        RequirementVersion.project_id == p.id, RequirementVersion.status == "aprobado"
    ).order_by(RequirementVersion.number.desc()).limit(1))


def _requisitos(db: Session, v: RequirementVersion, clases=_CLASES) -> list[str]:
    # Solo código y título: `source_note` es interna.
    items = list(db.scalars(select(RequirementItem).where(RequirementItem.version_id == v.id)
                            .order_by(RequirementItem.position, RequirementItem.id)))
    salida: list[str] = []
    for clase, titulo in clases:
        suyos = [i for i in items if i.kind == clase]
        if suyos:
            salida += [f"### {titulo}"] + [
                f"- {i.code}: {_linea(i.title)}{' (después)' if i.priority == 'despues' else ''}" for i in suyos]
    return salida


def _hitos(db: Session, p: Project) -> tuple[list[str], str]:
    hitos = list(db.scalars(select(PaymentMilestone).where(PaymentMilestone.project_id == p.id)
                            .order_by(PaymentMilestone.due_date.is_(None), PaymentMilestone.due_date, PaymentMilestone.id)))
    total: dict[str, Decimal] = {}
    for h in hitos:
        total[h.currency] = total.get(h.currency, Decimal(0)) + h.amount
    lineas = [f"- {_linea(h.title)}: {_monto(h.amount, h.currency)}"
              f"{f', vence el {_dia(h.due_date)}' if h.due_date else ''}" for h in hitos]
    return lineas, " y ".join(_monto(v, m) for m, v in sorted(total.items())) or PENDIENTE


def _plazo(p: Project) -> str:
    return f"Inicio: {_dia(p.start_date)}\nFin previsto: {_dia(p.end_date)}\n"


def _propuesta(db: Session, p: Project) -> str:
    v = _aprobada(db, p)
    _, total = _hitos(db, p)
    cabeza = (_cabeza(db, p, TITULOS["propuesta"])
              + f"\n## Necesidad\n\n{_linea(p.description) if p.description else PENDIENTE}\n\n## Qué se entrega\n\n")
    pie = (f"\n\n## Plazo\n\n{_plazo(p)}\n## Inversión\n\nTotal: {total}\nImpuestos: {PENDIENTE}\n\n"
           f"## Condiciones\n\nValidez de la propuesta: {PENDIENTE}\nGarantía: {PENDIENTE}\n"
           f"Qué necesitamos del cliente: {PENDIENTE}")
    lineas = _requisitos(db, v, _CLASES[:1]) if v else []
    return _cabe(cabeza, lineas, pie, "entregables más, en el levantamiento de requisitos")


def _alcance(db: Session, p: Project) -> str:
    v = _aprobada(db, p)
    if v is None:
        raise FaltaDato("El alcance se prepara cuando el cliente aprobó el levantamiento de requisitos.")
    cabeza = (_cabeza(db, p, TITULOS["alcance"])
              + f"Requisitos: versión {v.number}, aprobada el {fecha_lima(v.decided_at)}\n\n## Requisitos acordados\n\n")
    pie = (f"\n\n## Plazo\n\n{_plazo(p)}\n## Supuestos y dependencias\n\n{PENDIENTE}\n\n## Cambios\n\n"
           "Lo que no está en esta versión se pide como solicitud de cambio y se estima antes de empezar.")
    return _cabe(cabeza, _requisitos(db, v), pie, f"requisitos más, en la versión {v.number} del levantamiento")


def _acta_inicio(db: Session, p: Project) -> str:
    v = _aprobada(db, p)
    equipo = db.execute(select(User.full_name, ProjectMember.role_in_project).join(User, User.id == ProjectMember.user_id)
                        .where(ProjectMember.project_id == p.id, User.is_active.is_(True),
                               User.organization_id == p.organization_id).order_by(ProjectMember.id))
    cabeza = (_cabeza(db, p, TITULOS["acta_inicio"])
              + f"Requisitos: {f'versión {v.number}, aprobada el {fecha_lima(v.decided_at)}' if v else 'sin versión aprobada en la plataforma'}\n"
              + f"\n## Objetivo\n\n{_linea(p.description) if p.description else PENDIENTE}\n\n## Plazo\n\n{_plazo(p)}"
              + "\n## Equipo de Ninja Tech\n\n")
    pie = (f"\n\n## Responsable por el cliente\n\n{PENDIENTE}\n\n## Comunicación\n\n"
           f"Los avances se publican en el portal. Reuniones: {PENDIENTE}\n\n## Accesos y dependencias\n\n{PENDIENTE}\n\n"
           "## Riesgos iniciales\n\n"
           f"{PENDIENTE}\n\n## Declaración\n\nAl aprobar este documento, el cliente confirma el inicio del proyecto.")
    lineas = [f"- {_linea(n)}{f', {_linea(r)}' if r else ''}" for n, r in equipo]
    return _cabe(cabeza, lineas, pie, "personas más, en el proyecto")


def _cotizacion(db: Session, p: Project) -> str:
    lineas, total = _hitos(db, p)
    if not lineas:
        raise FaltaDato("La cotización sale de los hitos de pago. Crea al menos uno.")
    pie = (f"\n\n## Total\n\n{total}\nImpuestos: {PENDIENTE}\n\n## Condiciones\n\n"
           f"Validez: {PENDIENTE}\nForma de pago: {PENDIENTE}\nNo incluye: {PENDIENTE}")
    return _cabe(_cabeza(db, p, TITULOS["cotizacion"]) + "\n## Hitos de pago\n\n", lineas, pie,
                 "hitos más, incluidos en el total")


_TEXTOS = {"propuesta": _propuesta, "alcance": _alcance, "acta_inicio": _acta_inicio, "cotizacion": _cotizacion}


def crear_desde_plantilla(db: Session, p: Project, plantilla: str, tipo_id: int, user_id: int) -> ProjectDoc:
    doc = ProjectDoc(
        project_id=p.id, doc_type_id=tipo_id, title=f"{TITULOS[plantilla]}: {p.name}"[:160],
        summary="Generado con los datos del proyecto. Revísalo antes de publicarlo.",
        preview_md=_TEXTOS[plantilla](db, p),
        visibility=DocVisibility.INTERNAL, status=DocStatus.DRAFT, enabled=True,
        created_by=user_id, updated_by=user_id,
    )
    db.add(doc)
    db.flush()
    return doc
