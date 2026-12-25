"""Reglas de la oficina virtual: quién se ve en la planta y cómo cambia su estado."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.filtro_lineas import limite
from app.core.time_utils import utcnow
from app.db.models.office_presence import OfficePresence, estado_de_ruta
from app.db.models.user import User
from app.modules.auth.schemas import CurrentUser
from app.modules.office.schemas import PresenciaOut, OficinaOut, PresenciaIn, LatidoIn, LatidoOut


def _iniciales(nombre: str) -> str:
    partes = [p for p in (nombre or "").split() if p]
    if not partes:
        return "?"
    if len(partes) == 1:
        return partes[0][:2].upper()
    return (partes[0][0] + partes[-1][0]).upper()


def _de_fila(user: User, p: OfficePresence | None) -> PresenciaOut:
    """Sin fila propia se devuelven los valores por defecto.

    Así la oficina se dibuja entera desde el primer día, sin obligar a nadie
    a configurarse antes de aparecer.
    """
    return PresenciaOut(
        user_id=user.id,
        full_name=user.full_name or user.email,
        initials=_iniciales(user.full_name or user.email),
        status=p.estado_efectivo if p else "ausente",
        chosen_status=p.status if p else "auto",
        device_kind=p.device_kind if p else "ninguno",
        device_label=p.device_label if p else None,
        tools=[t for t in (p.tools.split(",") if p and p.tools else []) if t],
        outfit_color=p.outfit_color if p else "#3b82f6",
        hair_color=p.hair_color if p else "#2b1d12",
        seat=p.seat if p else None,
    )


def _mi_fila(db: Session, user: CurrentUser) -> OfficePresence:
    """La de quien llama. Si dos pestañas la crean a la vez, la segunda usa la de la primera."""
    buscar = select(OfficePresence).where(OfficePresence.user_id == user.id)
    fila = db.scalar(buscar)
    if fila is None:
        try:
            with db.begin_nested():
                fila = OfficePresence(organization_id=user.organization_id, user_id=user.id)
                db.add(fila)
        except IntegrityError:
            fila = db.scalars(buscar).one()
    return fila


# --------------------------------------------------------------------------
# Operaciones
# --------------------------------------------------------------------------


def ver_oficina(db: Session, user: CurrentUser) -> OficinaOut:
    usuarios = list(db.scalars(
        select(User).where(
            User.organization_id == user.organization_id,
            User.is_active.is_(True),
        ).order_by(User.id)
    ).all())
    if (lim := limite(db)) is not None:
        visibles = set(db.scalars(lim.personas()))
        usuarios = [u for u in usuarios if u.id in visibles]

    filas = {
        p.user_id: p
        for p in db.scalars(
            select(OfficePresence).where(OfficePresence.organization_id == user.organization_id)
        ).all()
    }
    return OficinaOut(people=[_de_fila(u, filas.get(u.id)) for u in usuarios])


def latido(db: Session, user: CurrentUser, payload: LatidoIn) -> LatidoOut:
    fila = _mi_fila(db, user)

    fila.auto_status = estado_de_ruta(payload.path)
    fila.last_seen_at = utcnow()
    db.commit()
    db.refresh(fila)
    return LatidoOut(status=fila.estado_efectivo)


def editar_lo_mio(db: Session, user: CurrentUser, payload: PresenciaIn) -> PresenciaOut:
    fila = _mi_fila(db, user)

    if payload.status is not None:
        fila.status = payload.status
    if payload.device_kind is not None:
        fila.device_kind = payload.device_kind
    if payload.device_label is not None:
        fila.device_label = payload.device_label.strip() or None
    if payload.tools is not None:
        fila.tools = ",".join(payload.tools)
    if payload.outfit_color is not None:
        fila.outfit_color = payload.outfit_color
    if payload.hair_color is not None:
        fila.hair_color = payload.hair_color

    db.commit()
    db.refresh(fila)

    yo = db.get(User, user.id)
    return _de_fila(yo, fila)
