from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.common import sesiones
from app.common.deps.auth import get_current_user, token_de
from app.common.rate_limit import rate_limit
from app.common.storage import IMAGE_TYPES, storage
from app.common.deps.database import get_db
from app.core.config import settings
from app.core.security import create_access_token, verify_password
from app.db.models.user import User
from app.modules.auth.schemas import (
    CurrentUser,
    GoogleConfigResponse,
    GoogleLoginRequest,
    LoginRequest,
    LoginResponse,
)
from app.modules.auth.services import recovery
from app.modules.auth.services.auth_service import AuthService
from app.modules.auth.services.clave_service import poner_clave, usar_enlace
from app.modules.audit.services.audit_service import AuditService

router = APIRouter(prefix="/auth", tags=["auth"])


class ProfileUpdate(BaseModel):
    full_name: str | None = None
    job_title: str | None = None


class AvatarDibujado(BaseModel):
    """La variante de avatar que la persona eligió entre las que se le
    ofrecen. Es un número y no una imagen: el dibujo lo hace el navegador a
    partir del nombre, así que no hay nada que guardar ni que servir."""

    variante: int = Field(ge=0, le=5)


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=128)


class RecoveryRequest(BaseModel):
    email: str = Field(min_length=3, max_length=180)


class BackupCodeUse(RecoveryRequest):
    code: str = Field(min_length=20, max_length=80)
    new_password: str = Field(min_length=8, max_length=128)


class CodeGeneration(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)


request_limit = rate_limit(max_requests=10, window_seconds=900, name="recover_access")
code_limit = rate_limit(max_requests=8, window_seconds=900, name="recover_code")
generate_limit = rate_limit(max_requests=5, window_seconds=900, name="generate_codes")


@router.post("/recovery/request", status_code=202, dependencies=[Depends(request_limit)])
def request_recovery(payload: RecoveryRequest, background: BackgroundTasks) -> dict[str, str]:
    background.add_task(recovery.request_by_email, payload.email.strip())
    return {"message": "Si la cuenta está activa, recibirás un enlace en el correo registrado."}


@router.post("/recovery/codes", dependencies=[Depends(generate_limit)])
def recovery_codes(
    payload: CodeGeneration,
    response: Response,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, list[str]]:
    user = recovery.active_user(db, id=current_user.id, organization_id=current_user.organization_id)
    if user is None or user.must_change_password or not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(400, "Verifica tu contraseña actual.")
    response.headers["Cache-Control"] = "no-store"
    return {"codes": recovery.generate_codes(db, user)}


@router.post("/recovery/code", dependencies=[Depends(code_limit)])
def reset_with_code(
    payload: BackupCodeUse, background: BackgroundTasks, db: Session = Depends(get_db),
) -> dict[str, str]:
    user = recovery.consume(db, payload.code, email=payload.email)
    if not user:
        db.rollback()
        raise HTTPException(400, "El correo o el código no son válidos. Revisa los datos o pide un enlace.")
    return _finish_reset(db, user, payload.new_password, "user.recovery_code_used", background)


def _finish_reset(
    db: Session, user: User, password: str, action: str, background: BackgroundTasks,
) -> dict[str, str]:
    if verify_password(password, user.password_hash):
        db.rollback()
        raise HTTPException(400, "La contraseña nueva debe ser distinta de la actual.")
    address = user.email
    poner_clave(db, user, password)
    AuditService(db).record(user.organization_id, action, "users", str(user.id), user.id)
    background.add_task(recovery.notify_changed, address)
    return {"message": "Contraseña guardada"}


class PasswordLinkUse(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    new_password: str = Field(min_length=8, max_length=128)


link_limit = rate_limit(max_requests=20, window_seconds=300, name="password_link")

# Auditoria 2026-11-25 (B1): sin esto se podian probar claves sin freno.
# 10 intentos en 5 minutos por IP: sobra para quien se equivoca.
login_limit = rate_limit(max_requests=settings.login_rate_limit_max, window_seconds=300, name="login")


@router.post("/login", response_model=LoginResponse, dependencies=[Depends(login_limit)])
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> LoginResponse:
    service = AuthService(db)
    user = service.authenticate(payload.email, payload.password)
    return LoginResponse.model_validate(service.build_login_response(user))


@router.get("/google/config", response_model=GoogleConfigResponse)
def google_login_config() -> GoogleConfigResponse:
    """Publico -- el frontend lo usa para decidir si muestra el boton de
    Google. `client_id` no es secreto (viaja igual en el HTML de cualquier
    pagina con el boton de Google), por eso es seguro exponerlo aca."""
    if not settings.google_client_id:
        return GoogleConfigResponse(enabled=False)
    return GoogleConfigResponse(enabled=True, client_id=settings.google_client_id)


google_limit = rate_limit(max_requests=settings.login_rate_limit_max, window_seconds=300, name="login_google")


@router.post("/google", response_model=LoginResponse, dependencies=[Depends(google_limit)])
def login_with_google(payload: GoogleLoginRequest, db: Session = Depends(get_db)) -> LoginResponse:
    service = AuthService(db)
    user = service.authenticate_google(payload.credential)
    return LoginResponse.model_validate(service.build_login_response(user))


@router.get("/me", response_model=CurrentUser)
def get_me(current_user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    return current_user


@router.patch("/profile")
def update_profile(
    payload: ProfileUpdate,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    user = db.get(User, current_user.id)
    if not user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    if payload.full_name is not None:
        user.full_name = payload.full_name
    if payload.job_title is not None:
        user.job_title = payload.job_title
    db.commit()
    return {"message": "Perfil actualizado"}


# Tres formas de tener cara, y una sola columna para las tres. Ver el
# comentario de `User.avatar_url`.
AVATAR_MAX_BYTES = 2 * 1024 * 1024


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


@router.post("/avatar")
async def subir_avatar(
    archivo: UploadFile = File(...),
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str | None]:
    """Sube una imagen de perfil."""
    user = db.get(User, current_user.id)
    if not user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    if archivo.content_type not in IMAGE_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Sólo se aceptan imágenes JPG, PNG o WEBP",
        )
    guardado = await storage.save(archivo, "avatares", IMAGE_TYPES, AVATAR_MAX_BYTES)
    return _cambiar_avatar(db, current_user, user, guardado.key)


@router.post("/avatar/dibujado")
def elegir_avatar_dibujado(
    payload: AvatarDibujado,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str | None]:
    """Elige una de las caras dibujadas a partir del nombre."""
    user = db.get(User, current_user.id)
    if not user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    return _cambiar_avatar(db, current_user, user, f"gen:{payload.variante}")


@router.delete("/avatar")
def quitar_avatar(
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str | None]:
    """Vuelve al avatar por defecto, el que sale del nombre."""
    user = db.get(User, current_user.id)
    if not user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    return _cambiar_avatar(db, current_user, user, None)


@router.post("/change-password")
def change_password(
    payload: PasswordChange,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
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
    token = create_access_token(user.email, extra={"role": user.role_code.value, "tv": user.token_version, "uid": user.id})
    return {"message": "Contraseña actualizada", "access_token": token}


@router.post("/password-link", dependencies=[Depends(link_limit)])
def use_password_link(
    payload: PasswordLinkUse, background: BackgroundTasks, db: Session = Depends(get_db),
) -> dict[str, str]:
    """Pública: quien tiene el enlace elige su contraseña, una sola vez."""
    mailed = payload.token.startswith(recovery.EMAIL_PREFIX)
    user = recovery.consume(db, payload.token) if mailed else usar_enlace(db, payload.token)
    if user is None:
        db.rollback()
        raise HTTPException(status_code=400, detail="El enlace ya se usó, caducó o no es válido. Pide uno nuevo.")
    action = "user.recovery_email_used" if mailed else "user.password_link_used"
    return _finish_reset(db, user, payload.new_password, action, background)


@router.post("/logout")
def logout(request: Request, db: Session = Depends(get_db)) -> dict[str, str]:
    """Anula el token de esta sesión. Responde igual sin él: cerrar sesión nunca falla."""
    token = token_de(request)
    if token:
        sesiones.cerrar(db, token)
    return {"message": "Sesión cerrada"}
