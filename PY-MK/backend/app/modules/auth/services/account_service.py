"""Cuenta propia: perfil, avatar, contraseña y recuperación del acceso."""

from __future__ import annotations

from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.common.storage import IMAGE_TYPES, storage
from app.core.security import create_access_token, verify_password
from app.db.models.user import User
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import BackupCodeUse, CurrentUser, PasswordChange, PasswordLinkUse, ProfileUpdate
from app.modules.auth.services import recovery
from app.modules.auth.services.clave_service import poner_clave, usar_enlace

# Tres formas de tener cara, y una sola columna para las tres. Ver el
# comentario de `User.avatar_url`.
AVATAR_MAX_BYTES = 2 * 1024 * 1024


def _propio(db: Session, current_user: CurrentUser) -> User:
    user = db.get(User, current_user.id)
    if not user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    return user


def update_profile(db: Session, current_user: CurrentUser, payload: ProfileUpdate) -> None:
    user = _propio(db, current_user)
    if payload.full_name is not None:
        user.full_name = payload.full_name
    if payload.job_title is not None:
        user.job_title = payload.job_title
    db.commit()


def _cambiar_avatar(
    db: Session,
    current_user: CurrentUser,
    user: User,
    nuevo: str | None,
) -> dict[str, str | None]:
    """Deja el avatar en `nuevo`, borra el archivo que sobra y lo audita.

    Los tres endpoints hacen exactamente esto y sólo cambian en de dónde sale
    `nuevo`; tenerlo en un sitio evita que uno de ellos olvide la auditoría o
    el borrado, que es justo lo que pasaba.
    """
    anterior = user.avatar_url
    user.avatar_url = nuevo
    db.commit()
    # El archivo viejo se borra después de confirmar, no antes: si la
    # transacción falla, la persona se queda sin avatar y sin forma de
    # recuperarlo. Un `gen:` no es un archivo, así que no hay nada que borrar.
    if anterior and not anterior.startswith("gen:"):
        storage.delete(anterior)
    AuditService(db).record(
        current_user.organization_id,
        "user.avatar_changed",
        "users",
        user.id,
        current_user.id,
    )
    db.commit()
    return {"avatar_url": user.avatar_url}


async def upload_avatar(db: Session, current_user: CurrentUser, archivo: UploadFile) -> dict[str, str | None]:
    user = _propio(db, current_user)
    if archivo.content_type not in IMAGE_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Sólo se aceptan imágenes JPG, PNG o WEBP",
        )
    guardado = await storage.save(archivo, "avatares", IMAGE_TYPES, AVATAR_MAX_BYTES)
    return _cambiar_avatar(db, current_user, user, guardado.key)


def set_avatar(db: Session, current_user: CurrentUser, nuevo: str | None) -> dict[str, str | None]:
    return _cambiar_avatar(db, current_user, _propio(db, current_user), nuevo)


def generate_recovery_codes(db: Session, current_user: CurrentUser, current_password: str) -> list[str]:
    user = recovery.active_user(db, id=current_user.id, organization_id=current_user.organization_id)
    if user is None or user.must_change_password or not verify_password(current_password, user.password_hash):
        raise HTTPException(400, "Verifica tu contraseña actual.")
    return recovery.generate_codes(db, user)


def _finish_reset(db: Session, user: User, password: str, action: str) -> str:
    """Guarda la contraseña y devuelve el correo al que avisar del cambio."""
    if verify_password(password, user.password_hash):
        db.rollback()
        raise HTTPException(400, "La contraseña nueva debe ser distinta de la actual.")
    address = user.email
    poner_clave(db, user, password)
    AuditService(db).record(user.organization_id, action, "users", str(user.id), user.id)
    return address


def reset_with_code(db: Session, payload: BackupCodeUse) -> str:
    user = recovery.consume(db, payload.code, email=payload.email)
    if not user:
        db.rollback()
        raise HTTPException(400, "El correo o el código no son válidos. Revisa los datos o pide un enlace.")
    return _finish_reset(db, user, payload.new_password, "user.recovery_code_used")


def reset_with_link(db: Session, payload: PasswordLinkUse) -> str:
    mailed = payload.token.startswith(recovery.EMAIL_PREFIX)
    user = recovery.consume(db, payload.token) if mailed else usar_enlace(db, payload.token)
    if user is None:
        db.rollback()
        raise HTTPException(status_code=400, detail="El enlace ya se usó, caducó o no es válido. Pide uno nuevo.")
    action = "user.recovery_email_used" if mailed else "user.password_link_used"
    return _finish_reset(db, user, payload.new_password, action)


def change_password(db: Session, current_user: CurrentUser, payload: PasswordChange) -> str:
    """Devuelve el token nuevo de la sesión que sigue abierta."""
    user = recovery.active_user(db, id=current_user.id, organization_id=current_user.organization_id)
    if not user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Contraseña actual incorrecta")
    if payload.new_password == payload.current_password:
        raise HTTPException(status_code=400, detail="La contraseña nueva debe ser distinta de la actual")
    poner_clave(db, user, payload.new_password)
    AuditService(db).record(
        current_user.organization_id,
        "user.password_changed",
        "users",
        str(user.id),
        current_user.id,
    )
    # Las demás sesiones se cierran; esta sigue con un token nuevo.
    return create_access_token(user.email, extra={"role": user.role_code.value, "tv": user.token_version, "uid": user.id})
