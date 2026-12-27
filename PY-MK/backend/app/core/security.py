import hashlib
import hmac
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import jwt
from jwt import ExpiredSignatureError, InvalidTokenError
from passlib.context import CryptContext

from app.core.config import settings


pwd_context = CryptContext(schemes=["pbkdf2_sha256"], deprecated="auto")


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    if not formato_antiguo(hashed_password):
        return pwd_context.verify(plain_password, hashed_password)

    # Solo cuentas de las primeras etapas: al entrar pasan al formato actual (AuthService.authenticate).
    calculado = hashlib.sha256(plain_password.encode("utf-8")).hexdigest()
    return hmac.compare_digest(calculado.encode(), hashed_password.encode())


def formato_antiguo(hashed_password: str) -> bool:
    return not hashed_password.startswith("$pbkdf2-sha256$")


def email_fingerprint(email: str) -> str:
    return hashlib.sha256(email.strip().casefold().encode("utf-8")).hexdigest()


def create_access_token(
    subject: str,
    expires_delta: timedelta | None = None,
    extra: dict[str, Any] | None = None,
) -> str:
    expire = datetime.now(UTC) + (
        expires_delta or timedelta(minutes=settings.access_token_expire_minutes)
    )
    # jti: dos entradas en el mismo segundo no comparten token, y cerrar una no cierra la otra.
    payload: dict[str, Any] = {"sub": subject, "exp": expire, "jti": uuid4().hex}
    if extra:
        payload.update(extra)
    return jwt.encode(
        payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm
    )


def decode_access_token(token: str) -> dict[str, Any]:
    return jwt.decode(
        token,
        settings.jwt_secret_key,
        algorithms=[settings.jwt_algorithm],
        options={"require": ["exp", "sub"]},
    )


def is_token_expired(token: str) -> bool:
    try:
        decode_access_token(token)
        return False
    except ExpiredSignatureError:
        return True
    except InvalidTokenError:
        return True
