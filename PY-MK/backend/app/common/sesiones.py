"""Cerrar una sesión de verdad: su token deja de valer aunque no haya caducado.

Solo afecta a esa sesión. Las demás de la misma persona siguen abiertas; para
cerrarlas todas está `User.token_version`.
"""

from datetime import UTC, datetime
from hashlib import sha256

from jwt import InvalidTokenError
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import decode_access_token
from app.core.time_utils import utcnow
from app.db.models.revoked_session import RevokedSession


def _resumen(token: str) -> str:
    return sha256(token.encode("utf-8")).hexdigest()


def esta_cerrada(db: Session, token: str) -> bool:
    return db.scalar(select(RevokedSession.digest).where(RevokedSession.digest == _resumen(token))) is not None


def cerrar(db: Session, token: str) -> None:
    """No hace nada con un token caducado o que no firmó este servidor."""
    try:
        caduca = datetime.fromtimestamp(decode_access_token(token)["exp"], UTC).replace(tzinfo=None)
    except InvalidTokenError:
        return
    db.execute(delete(RevokedSession).where(RevokedSession.expires_at < utcnow()))
    if not esta_cerrada(db, token):
        db.add(RevokedSession(digest=_resumen(token), expires_at=caduca))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()  # dos cierres a la vez: ya quedó cerrada
