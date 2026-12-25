from fastapi import APIRouter, BackgroundTasks, Depends, File, Request, Response, UploadFile
from sqlalchemy.orm import Session

from app.common import sesion_cookie, sesiones
from app.common.deps.auth import get_current_user, token_de
from app.common.rate_limit import rate_limit
from app.common.deps.database import get_db
from app.core.config import settings
from app.modules.auth.schemas import (
    AvatarDibujado,
    BackupCodeUse,
    CodeGeneration,
    CurrentUser,
    GoogleConfigResponse,
    GoogleLoginRequest,
    LoginRequest,
    LoginResponse,
    PasswordChange,
    PasswordLinkUse,
    ProfileUpdate,
    RecoveryRequest,
)
from app.modules.auth.services import account_service, recovery
from app.modules.auth.services.auth_service import AuthService

router = APIRouter(prefix="/auth", tags=["auth"])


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
    codes = account_service.generate_recovery_codes(db, current_user, payload.current_password)
    response.headers["Cache-Control"] = "no-store"
    return {"codes": codes}


@router.post("/recovery/code", dependencies=[Depends(code_limit)])
def reset_with_code(
    payload: BackupCodeUse, background: BackgroundTasks, db: Session = Depends(get_db),
) -> dict[str, str]:
    address = account_service.reset_with_code(db, payload)
    background.add_task(recovery.notify_changed, address)
    return {"message": "Contraseña guardada"}


link_limit = rate_limit(max_requests=20, window_seconds=300, name="password_link")

# Auditoria 2026-11-25 (B1): sin esto se podian probar claves sin freno.
# 10 intentos en 5 minutos por IP: sobra para quien se equivoca.
login_limit = rate_limit(max_requests=settings.login_rate_limit_max, window_seconds=300, name="login")


@router.post("/login", response_model=LoginResponse, dependencies=[Depends(login_limit)])
def login(payload: LoginRequest, response: Response, db: Session = Depends(get_db)) -> LoginResponse:
    service = AuthService(db)
    user = service.authenticate(payload.email, payload.password)
    datos = LoginResponse.model_validate(service.build_login_response(user))
    sesion_cookie.poner(response, datos.access_token)
    return datos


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
def login_with_google(
    payload: GoogleLoginRequest, response: Response, db: Session = Depends(get_db),
) -> LoginResponse:
    service = AuthService(db)
    user = service.authenticate_google(payload.credential)
    datos = LoginResponse.model_validate(service.build_login_response(user))
    sesion_cookie.poner(response, datos.access_token)
    return datos


@router.get("/me", response_model=CurrentUser)
def get_me(current_user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    return current_user


@router.patch("/profile")
def update_profile(
    payload: ProfileUpdate,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    account_service.update_profile(db, current_user, payload)
    return {"message": "Perfil actualizado"}


@router.post("/avatar")
async def subir_avatar(
    archivo: UploadFile = File(...),
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str | None]:
    """Sube una imagen de perfil."""
    return await account_service.upload_avatar(db, current_user, archivo)


@router.post("/avatar/dibujado")
def elegir_avatar_dibujado(
    payload: AvatarDibujado,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str | None]:
    """Elige una de las caras dibujadas a partir del nombre."""
    return account_service.set_avatar(db, current_user, f"gen:{payload.variante}")


@router.delete("/avatar")
def quitar_avatar(
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str | None]:
    """Vuelve al avatar por defecto, el que sale del nombre."""
    return account_service.set_avatar(db, current_user, None)


@router.post("/change-password")
def change_password(
    payload: PasswordChange,
    response: Response,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    token = account_service.change_password(db, current_user, payload)
    sesion_cookie.poner(response, token)
    return {"message": "Contraseña actualizada", "access_token": token}


@router.post("/password-link", dependencies=[Depends(link_limit)])
def use_password_link(
    payload: PasswordLinkUse, background: BackgroundTasks, db: Session = Depends(get_db),
) -> dict[str, str]:
    """Pública: quien tiene el enlace elige su contraseña, una sola vez."""
    address = account_service.reset_with_link(db, payload)
    background.add_task(recovery.notify_changed, address)
    return {"message": "Contraseña guardada"}


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)) -> dict[str, str]:
    """Anula el token de esta sesión. Responde igual sin él: cerrar sesión nunca falla."""
    token = token_de(request)
    if token:
        sesiones.cerrar(db, token)
        if token == sesion_cookie.leer(request):
            sesion_cookie.quitar(response)
    return {"message": "Sesión cerrada"}
