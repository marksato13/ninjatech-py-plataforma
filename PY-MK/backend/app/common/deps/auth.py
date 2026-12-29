from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
from jwt import ExpiredSignatureError, InvalidTokenError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common import accesos, filtro_lineas, modulos_persona, sesion_cookie, sesiones
from app.common.deps.database import get_db
from app.core.config import settings
from app.core.security import decode_access_token, email_fingerprint
from app.db.models.user import User
from app.db.models.enums import RoleCode, UserStatus
from app.db.repositories.users import UserRepository
from app.modules.auth.schemas import CurrentUser


# Lo único que puede hacer quien debe cambiar su contraseña temporal.
_CON_CLAVE_TEMPORAL = frozenset({"/api/v1/auth/me", "/api/v1/auth/change-password", "/api/v1/auth/logout"})


class SesionBearer(OAuth2PasswordBearer):
    """`Authorization: Bearer` o la cookie del navegador. El contrato publicado es el mismo."""

    async def __call__(self, request: Request) -> str | None:
        return token_de(request) or await super().__call__(request)


oauth2_scheme = SesionBearer(tokenUrl="/api/v1/auth/login", scheme_name="OAuth2PasswordBearer")


def get_current_user(
    token: str = Depends(oauth2_scheme), db: Session = Depends(get_db), request: Request = None
) -> CurrentUser:
    """Sin `request` (el WebSocket de alertas) no hay ruta que comprobar."""
    credentials_error = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="No se pudo validar tu sesión. Vuelve a entrar.",
        headers={"WWW-Authenticate": "Bearer"},
    )

    try:
        payload = decode_access_token(token)
        email = payload.get("sub")
        if not email:
            raise credentials_error
    except ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Tu sesión caducó. Vuelve a entrar.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except InvalidTokenError as exc:
        raise credentials_error from exc

    if sesiones.esta_cerrada(db, token):
        raise credentials_error

    user = UserRepository(db).get_by_email(email)
    # Un token sin versión es anterior a este control y vale como versión 0.
    if not user or payload.get("tv", 0) != user.token_version:
        raise credentials_error
    if "uid" in payload:
        if payload["uid"] != user.id:
            raise credentials_error
    elif settings.is_production:
        # La cuenta nueva puede reutilizar un correo que tuvo otro titular.
        raise credentials_error
    elif db.scalar(select(User.id).where(
        User.archived_email_digest == email_fingerprint(email)
    ).limit(1)) is not None:
        # Un token antiguo basado únicamente en el correo no identifica al titular nuevo.
        raise credentials_error

    if not user.is_active or user.status != UserStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="La cuenta está desactivada",
        )

    if user.must_change_password and (request is None or request.scope["path"] not in _CON_CLAVE_TEMPORAL):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Debes cambiar tu contraseña temporal")

    if user.role_code == RoleCode.PARTNER:
        path = request.scope["path"] if request is not None else ""
        method = request.method if request is not None else ""
        if not ((method == "GET" and (path in {"/api/v1/auth/me", "/api/v1/navigation/me", "/api/v1/alliances/projects",
                                                "/api/v1/services/my-capabilities"}
                                     or path.startswith("/api/v1/alliances/projects/")))
                or (method in {"GET", "PUT"} and path == "/api/v1/dashboard-goals")
                or (method == "POST" and path in _CON_CLAVE_TEMPORAL | {"/api/v1/auth/recovery/codes"})):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Acceso limitado a Alianzas")

    actual = CurrentUser(
        id=user.id,
        organization_id=user.organization_id,
        email=user.email,
        role=user.role_code.value,
        full_name=user.full_name,
        must_change_password=user.must_change_password,
        # Sin esto se quedaba en None en cada peticion: la foto se guardaba
        # bien, pero `/auth/me` devolvia un usuario sin ella y la persona
        # volvia a sus iniciales al recargar. El esquema ya la esperaba.
        avatar_url=user.avatar_url,
    )
    # El acceso se calcula una vez por petición (37-P); una sesión reutilizada no arrastra el de la anterior.
    accesos.olvidar(db)
    if request is not None:
        modulos_persona.exigir(db, actual, request)
    filtro_lineas.aplicar(db, actual)
    return actual


def token_de(request: Request) -> str | None:
    esquema, _, token = request.headers.get("authorization", "").partition(" ")
    if esquema.lower() == "bearer" and token.strip():
        return token.strip()
    return sesion_cookie.leer(request)


def get_current_user_optional(
    request: Request, db: Session = Depends(get_db)
) -> CurrentUser | None:
    """Para rutas publicas que se comportan distinto con sesion.

    Sin token, o con uno invalido o caducado, devuelve None: la ruta sigue
    siendo publica y trata a quien llama como anonimo.

    Usa `token_de` y no OAuth2PasswordBearer(auto_error=False):
    con este ultimo, OpenAPI publica la ruta como si exigiera sesion y el
    contrato (oasdiff) la marca como "ya no admite acceso anonimo".
    """
    token = token_de(request)
    if token is None:
        return None
    try:
        return get_current_user(token=token, db=db, request=request)
    except HTTPException as exc:
        # Sesión válida pero sin permiso para esto: se rechaza, no se trata como anónimo (37-P).
        if exc.status_code == status.HTTP_403_FORBIDDEN and exc.detail == modulos_persona.SIN_ACCESO:
            raise
        return None


def require_roles(*allowed_roles: str):
    def dependency(
        current_user: CurrentUser = Depends(get_current_user),
    ) -> CurrentUser:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail="No tienes permiso para esto"
            )
        return current_user

    return dependency
