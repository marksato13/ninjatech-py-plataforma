from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class RevokedSession(Base):
    """Sesión cerrada por su dueño. Se guarda el resumen del token, nunca el token.

    La fila deja de hacer falta cuando el token caduca por sí solo.
    """

    __tablename__ = "revoked_sessions"

    digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime, index=True, nullable=False)
