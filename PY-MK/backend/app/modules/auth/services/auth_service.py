from google.auth.exceptions import GoogleAuthError, TransportError
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.exceptions import AppError
from app.core.security import create_access_token, formato_antiguo, hash_password, verify_password
from app.core.time_utils import utcnow
from app.db.models.enums import RoleCode, UserStatus
from app.db.models.user import User
from app.db.repositories.users import UserRepository
from app.modules.audit.services.audit_service import AuditService


class AuthService:
    def __init__(self, db: Session):
        self.db = db
        self.user_repository = UserRepository(db)

    def authenticate(self, email: str, password: str) -> User | None:
        user = self.user_repository.get_by_email(email)
        if user is None:
            # El correo no distingue mayúsculas. Si hay dos cuentas antiguas que solo
            # difieren en eso, no se elige por la persona.
            iguales = self.db.scalars(
                select(User).where(func.lower(User.email) == email.strip().lower()).limit(2)
            ).all()
            user = iguales[0] if len(iguales) == 1 else None
        if not user or not verify_password(password, user.password_hash):
            raise AppError("Correo o contraseña incorrectos", 401)
        if formato_antiguo(user.password_hash):
            # Solo si sigue siendo la misma: un cambio de contraseña simultáneo no se pisa.
            self.db.execute(
                update(User)
                .where(User.id == user.id, User.password_hash == user.password_hash)
                .values(password_hash=hash_password(password))
                .execution_options(synchronize_session=False)
            )
        user.last_login_at = utcnow()
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        return user

    def authenticate_google(self, credential: str) -> User:
        """Valida la identidad y conserva el rol y la organización de la cuenta local."""
        if not settings.google_client_id:
            raise AppError("El ingreso con Google está desactivado.", 503)

        try:
            payload = google_id_token.verify_oauth2_token(
                credential, google_requests.Request(), settings.google_client_id
            )
        except TransportError as exc:
            raise AppError("Google no responde. Ingresa con tu contraseña o vuelve a intentarlo.", 503) from exc
        except (ValueError, TypeError, GoogleAuthError) as exc:
            raise AppError("La sesión de Google no es válida. Inténtalo nuevamente.", 401) from exc

        subject = payload.get("sub")
        email = payload.get("email")
        if not isinstance(subject, str) or not subject.strip() or len(subject) > 255 or not isinstance(email, str):
            raise AppError("Identidad de Google incompleta.", 401)
        email = email.strip().lower()
        if not email or payload.get("email_verified") is not True:
            raise AppError("Google debe verificar tu correo.", 401)

        # Google puede verificar un correo externo sin seguir controlando su buzón.
        if not email.endswith("@gmail.com") and not payload.get("hd"):
            raise AppError("Usa tu contraseña de Ninja Tech para este correo externo.", 403)

        # Puede haber direcciones antiguas que solo difieren por mayúsculas.
        matches = self.db.scalars(
            select(User).where(func.lower(User.email) == email).limit(2).with_for_update()
        ).all()
        if len(matches) != 1:
            raise AppError("Consulta a tu administrador para habilitar el acceso con este correo.", 404)
        user = matches[0]
        if not user.is_active or user.status != UserStatus.ACTIVE or user.archived_at is not None:
            raise AppError("Tu cuenta está inactiva. Consulta a tu administrador.", 403)
        if user.must_change_password:
            raise AppError("Configura primero tu contraseña con el enlace de bienvenida o recuperación.", 403)
        if user.google_subject is not None and user.google_subject != subject:
            raise AppError("Esta identidad de Google no corresponde a tu cuenta.", 403)

        if user.google_subject is None:
            user.google_subject = subject
            try:
                self.db.flush()
            except IntegrityError as exc:
                self.db.rollback()
                raise AppError("Esta identidad de Google ya está vinculada a otra cuenta.", 403) from exc
        user.last_login_at = utcnow()
        AuditService(self.db).record(user.organization_id, "user.google_login", "users", str(user.id), user.id)
        return user

    def build_login_response(self, user: User) -> dict[str, object]:
        token = create_access_token(user.email, extra={"role": user.role_code.value, "tv": user.token_version, "uid": user.id})
        redirect_to = (
            "/dashboard"
            if user.role_code in {RoleCode.SUPER_ADMIN, RoleCode.ADMIN, RoleCode.COLLABORATOR}
            else "/portal"
        )
        if user.role_code == RoleCode.PARTNER:
            redirect_to = "/clave" if user.must_change_password else "/portal/projects"
        datos: dict[str, str | int] = {
            "id": user.id,
            "name": user.full_name,
            "role": user.role_code.value,
            "email": user.email,
            "job_title": user.job_title or "",
        }
        # La cabecera pinta la foto con lo que guarda el login. Sin esto, quien
        # entraba veia sus iniciales hasta volver a elegir avatar, aunque ya
        # tuviera uno guardado.
        #
        # Se omite la clave en vez de mandarla a null: este diccionario declara
        # `str | int`, y ensancharlo a `str | int | None` haria anulables TODOS
        # sus campos a la vez, `name` y `email` incluidos. El contrato OpenAPI
        # lo rechaza con razon. El frontend ya lee `user.avatar_url ?? null`,
        # que trata igual la clave ausente.
        if user.avatar_url:
            datos["avatar_url"] = user.avatar_url
        return {
            "access_token": token,
            "token_type": "bearer",
            "redirect_to": redirect_to,
            "user": datos,
        }
