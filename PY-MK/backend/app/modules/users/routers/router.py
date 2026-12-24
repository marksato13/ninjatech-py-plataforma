from datetime import UTC
from secrets import token_urlsafe

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.common.filtro_lineas import limite
from app.common.rate_limit import rate_limit
from app.modules.auth.services import recovery
from app.common.modulos_persona import apagados

from app.core.security import email_fingerprint, hash_password
from app.core.time_utils import utcnow
from app.db.base import Base
from app.db.models.audit_log import AuditLog
from app.db.models.business_line import UserLine
from app.db.models.collaborator_profile import CollaboratorProfile
from app.db.models.enums import RoleCode, UserStatus
from app.db.models.password_link import PasswordLink
from app.db.models.role import Role
from app.db.models.user import User
from app.db.models.user_module_block import UserModuleBlock
from app.db.repositories.base import Repository
from app.db.repositories.users import UserRepository
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.services.clave_service import crear_enlace
from app.modules.users.schemas import UserCreate, UserRead, UserUpdate
from app.modules.users.schemas.user import PasswordLinkRead

router = APIRouter(prefix="/users", tags=["users"])

_CON_DATOS = HTTPException(
    status.HTTP_409_CONFLICT,
    "Este usuario tiene actividad o datos asociados. Desactívalo o usa Archivar cuenta para conservar su historial.",
)


def _protege_ultimo_super_admin(db: Session, user: User) -> None:
    """Siempre queda al menos un super_admin que pueda entrar.

    Bloquea las filas de todos ellos: si dos se quitan a la vez, uno espera y
    vuelve a contar.
    """
    activos = db.scalars(
        select(User.id).where(
            User.organization_id == user.organization_id,
            User.role_code == RoleCode.SUPER_ADMIN,
            User.is_active.is_(True),
            User.status == UserStatus.ACTIVE,
        ).order_by(User.id).with_for_update()
    ).all()
    if list(activos) == [user.id]:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Es el único super admin activo. Nombra otro antes de cambiarlo.",
        )


def _tiene_datos(db: Session, user_id: int, *, sin_perfil_vacio: bool = False, sin_auditoria: bool = False) -> bool:
    """¿Alguna tabla apunta a este usuario?

    No basta con esperar el error de la base: el ORM vacía solo las referencias
    que admiten nulo (la auditoría perdería quién hizo cada cosa) y otras se
    borrarían en cascada.
    """
    for tabla in Base.metadata.tables.values():
        if tabla.name in ("user_lines", "user_module_blocks", "user_capabilities", "password_links", "account_recovery"):
            continue  # es un permiso, no un dato: se va con el usuario
        if sin_auditoria and tabla.name == "audit_logs":
            continue
        if sin_perfil_vacio and tabla.name == "collaborator_profiles":
            continue
        for columna in tabla.columns:
            if any(fk.column.table.name == "users" for fk in columna.foreign_keys):
                if db.execute(select(columna).where(columna == user_id).limit(1)).first() is not None:
                    return True
    return False


@router.get("/", response_model=list[UserRead])
def list_users(
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> list[UserRead]:
    usuarios = [u for u in UserRepository(db).list_users(current_user.organization_id) if u.archived_at is None]
    if (lim := limite(db)) is not None:
        visibles = set(db.scalars(lim.personas()))
        usuarios = [u for u in usuarios if u.id in visibles]
    if "users" in apagados(db, current_user):
        return [UserRead(id=u.id, full_name=u.full_name, email="", role_code=u.role_code.value, is_active=u.is_active)
                for u in usuarios]
    return [UserRead.model_validate(user) for user in usuarios]


@router.post("/", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> UserRead:
    if payload.organization_id != current_user.organization_id:
        raise HTTPException(status_code=403, detail="No tienes acceso a esa organización")

    if payload.role_code == RoleCode.PARTNER.value and current_user.role != RoleCode.SUPER_ADMIN.value:
        raise HTTPException(403, "Solo super_admin puede crear cuentas de aliados")

    # 01-P-05: solo super_admin puede dar de alta un super_admin o un admin.
    # Mismo criterio que update_user() -- un admin no puede escalar
    # privilegios ni de sí mismo ni de terceros vía el path de creación.
    if current_user.role != RoleCode.SUPER_ADMIN.value and payload.role_code in (
        RoleCode.SUPER_ADMIN.value,
        RoleCode.ADMIN.value,
    ):
        raise HTTPException(
            status_code=403, detail="Solo un super admin puede crear administradores"
        )

    lim = limite(db)
    if lim is not None and not lim.lineas:
        # Dejaría una cuenta que ni quien la creó podría ver.
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes ninguna línea asignada.")

    repository = UserRepository(db)
    if repository.get_by_email(payload.email):
        raise HTTPException(status_code=400, detail="Ese correo ya está registrado")

    role = db.scalar(select(Role).where(Role.code == payload.role_code))
    if not role:
        raise HTTPException(status_code=400, detail="Rol no válido")

    user = User(
        organization_id=payload.organization_id,
        role_id=role.id,
        role_code=RoleCode(payload.role_code),
        full_name=payload.full_name,
        email=payload.email,
        password_hash=hash_password(payload.password),
        status=UserStatus.ACTIVE,
        job_title=payload.job_title,
        is_active=True,
        must_change_password=True,  # la contraseña la puso otra persona
    )
    db.add(user)
    if user.role_code == RoleCode.COLLABORATOR:
        db.flush()
        db.add(CollaboratorProfile(user_id=user.id, position_title=payload.job_title))
        if lim is not None:
            # Quien crea un colaborador con líneas limitadas se lo lleva a las suyas.
            db.add_all([UserLine(user_id=user.id, line_id=x) for x in sorted(lim.lineas)])
    db.commit()
    db.refresh(user)
    is_privileged = payload.role_code in (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    AuditService(db).record(
        current_user.organization_id,
        "user.created",
        "users",
        str(user.id),
        current_user.id,
        metadata_json=f'{{"role_code":"{payload.role_code}","privileged":{str(is_privileged).lower()}}}' if is_privileged else None,
    )
    return UserRead.model_validate(user)


@router.put("/{user_id}", response_model=UserRead)
def update_user(
    user_id: int,
    payload: UserUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> UserRead:
    user = Repository(db).get_by_id(User, user_id)
    if not user or user.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    if (lim := limite(db)) is not None and user.id not in set(db.scalars(lim.personas())):
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    # Admin no puede editar a super_admin ni a otros admin (solo a su propio registro)
    if current_user.role == RoleCode.ADMIN.value:
        target_role = user.role_code.value if user.role_code else None
        if target_role == RoleCode.SUPER_ADMIN.value:
            raise HTTPException(status_code=403, detail="Un administrador no puede modificar a un super admin")
        if target_role == RoleCode.ADMIN.value and user.id != current_user.id:
            raise HTTPException(status_code=403, detail="Un administrador no puede modificar a otro administrador")

    data = payload.model_dump(exclude_unset=True)

    # Estos campos no admiten vacío: enviarlos en nulo equivale a no tocarlos.
    data = {k: v for k, v in data.items() if v is not None or k == "job_title"}

    if user.role_code == RoleCode.SUPER_ADMIN and (
        data.get("is_active") is False
        or data.get("role_code", RoleCode.SUPER_ADMIN.value) != RoleCode.SUPER_ADMIN.value
    ):
        _protege_ultimo_super_admin(db, user)

    changing_role = data.get("role_code", user.role_code.value) != user.role_code.value
    if user.archived_at is not None:
        raise HTTPException(409, "La cuenta fue archivada y ya no puede reactivarse.")
    # Cambio de rol: solo super_admin puede hacerlo
    ensure_profile = data.get("role_code") == RoleCode.COLLABORATOR.value
    if "role_code" in data and data["role_code"] is not None:
        if current_user.role != RoleCode.SUPER_ADMIN.value:
            raise HTTPException(status_code=403, detail="Solo un super admin puede cambiar roles")
        new_role = db.scalar(select(Role).where(Role.code == data["role_code"]))
        if not new_role:
            raise HTTPException(status_code=400, detail="Rol no válido")
        user.role_id = new_role.id
        user.role_code = RoleCode(data.pop("role_code"))

    if data.get("is_active") is False or changing_role:
        # Primero bloquear la cuenta, igual que al consumir el enlace.
        db.flush()
        db.scalar(select(User.id).where(User.id == user.id).with_for_update())
        recovery.revoke_recovery(db, user)
        db.execute(delete(PasswordLink).where(PasswordLink.user_id == user.id))
        user.token_version = User.token_version + 1

    for field, value in data.items():
        setattr(user, field, value)

    db.add(user)
    if ensure_profile:
        # Comparte el bloqueo de usuario con la vinculación manual.
        db.flush()
        db.scalar(select(User.id).where(User.id == user.id).with_for_update())
        existing = db.scalar(select(CollaboratorProfile.id).where(CollaboratorProfile.user_id == user.id))
        if existing is None:
            db.add(CollaboratorProfile(user_id=user.id, position_title=user.job_title))
    db.commit()
    db.refresh(user)
    AuditService(db).record(
        current_user.organization_id,
        "user.updated",
        "users",
        str(user.id),
        current_user.id,
    )
    return UserRead.model_validate(user)


@router.post("/{user_id}/recovery-email", dependencies=[Depends(
    rate_limit(max_requests=15, window_seconds=900, name="admin_recovery")
)])
def send_recovery_email(
    user_id: int,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """El administrador solicita el envío. Nunca recibe el enlace por este medio."""
    lim = limite(db)
    if lim is not None and db.scalar(select(User.id).where(
        User.organization_id == current_user.organization_id, User.id == user_id, User.id.in_(lim.personas()),
    )) is None:
        raise HTTPException(404, "Cuenta no disponible.")
    user = recovery.active_user(db, id=user_id, organization_id=current_user.organization_id)
    if user is None:
        raise HTTPException(404, "Cuenta no disponible.")
    if user.role_code == RoleCode.SUPER_ADMIN or (
        current_user.role == RoleCode.ADMIN.value and user.role_code not in (RoleCode.COLLABORATOR, RoleCode.CLIENT)
    ):
        raise HTTPException(403, "Esta cuenta debe recuperar su acceso desde el inicio de sesión.")
    if not recovery.issue_email(db, user, current_user.id):
        raise HTTPException(503, "No se pudo enviar. Verifica el correo y la configuración o espera 15 minutos.")
    return {"message": "El servidor de correo aceptó el envío."}


@router.post("/{user_id}/password-link", response_model=PasswordLinkRead, status_code=status.HTTP_201_CREATED)
def create_password_link(
    user_id: int,
    response: Response,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> PasswordLinkRead:
    """Enlace de un solo uso para que la persona elija su contraseña. Anula el anterior."""
    user = db.scalar(select(User).where(
        User.id == user_id, User.organization_id == current_user.organization_id).with_for_update())
    if user is None:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    if user.role_code == RoleCode.SUPER_ADMIN:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Un super admin cambia su contraseña desde su perfil")
    if not user.is_active or user.status != UserStatus.ACTIVE:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "La cuenta está desactivada")
    token, caduca = crear_enlace(db, user)
    AuditService(db).record(
        current_user.organization_id, "user.password_link_created", "users", str(user_id), current_user.id)
    response.headers["Cache-Control"] = "no-store"
    return PasswordLinkRead(token=token, expires_at=caduca.replace(tzinfo=UTC))


@router.post("/{user_id}/archive")
def archive_user(
    user_id: int,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    user = db.scalar(select(User).where(
        User.id == user_id, User.organization_id == current_user.organization_id,
    ))
    if user is None:
        raise HTTPException(404, "Usuario no encontrado.")
    if user.id == current_user.id:
        raise HTTPException(409, "No puedes archivar tu propia cuenta.")
    if user.role_code == RoleCode.SUPER_ADMIN:
        _protege_ultimo_super_admin(db, user)
    db.refresh(user, with_for_update=True)
    if user.archived_at is not None:
        return {"message": "Cuenta archivada."}

    user.archived_email_digest = email_fingerprint(user.email)
    user.google_subject = None
    user.email = f"archived-{user.id}-{token_urlsafe(18).lower()}@example.invalid"
    user.password_hash = hash_password(token_urlsafe(32))
    user.archived_at = utcnow()
    user.is_active = False
    user.status = UserStatus.INACTIVE
    user.token_version += 1

    for model in (UserLine, UserModuleBlock, PasswordLink):
        db.execute(delete(model).where(model.user_id == user.id))
    db.execute(Base.metadata.tables["user_capabilities"].delete().where(
        Base.metadata.tables["user_capabilities"].c.user_id == user.id
    ))
    recovery.revoke_recovery(db, user)
    AuditService(db).record(current_user.organization_id, "user.archived", "users", str(user.id), current_user.id)
    return {"message": "Cuenta archivada."}


@router.delete("/{user_id}")
def delete_user(
    user_id: int,
    current_user: CurrentUser = Depends(require_roles(RoleCode.SUPER_ADMIN.value)),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    user = Repository(db).get_by_id(User, user_id)
    if not user or user.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    if user.role_code == RoleCode.SUPER_ADMIN:
        _protege_ultimo_super_admin(db, user)
    if user.id == current_user.id:
        raise HTTPException(409, "No puedes eliminar tu propia cuenta.")
    db.refresh(user, with_for_update=True)
    if user.archived_at is not None:
        raise HTTPException(409, "La cuenta está archivada para conservar su historial.")
    perfil = db.scalar(select(CollaboratorProfile).where(CollaboratorProfile.user_id == user_id).with_for_update())
    perfil_vacio = perfil is not None and all(
        getattr(perfil, column.key) in (None, "")
        for column in CollaboratorProfile.__table__.columns
        if column.key not in {"id", "user_id", "position_title"}
    )
    inactive = not user.is_active
    if (not inactive and user.last_login_at is not None) or _tiene_datos(
        db, user_id, sin_perfil_vacio=perfil_vacio, sin_auditoria=inactive,
    ):
        raise _CON_DATOS
    if db.scalar(select(AuditLog.id).where(
        AuditLog.user_id == user_id, AuditLog.organization_id != current_user.organization_id,
    ).limit(1)) is not None:
        raise _CON_DATOS
    try:
        audit = AuditLog.__table__
        actor = audit.c.user_id == user_id
        subject = (audit.c.entity_type == "users") & (audit.c.entity_id == str(user_id))
        email_in_metadata = func.lower(audit.c.metadata_json).contains(user.email.lower(), autoescape=True)
        updates = update(audit).where(audit.c.organization_id == current_user.organization_id)
        db.execute(updates.where(or_(actor, subject, email_in_metadata)).values(metadata_json=None))
        db.execute(updates.where(actor).values(user_id=None))
        db.execute(updates.where(subject).values(entity_id=None))
        if perfil_vacio:
            db.delete(perfil)
            db.flush()
        db.execute(delete(UserLine).where(UserLine.user_id == user_id))
        db.execute(delete(UserModuleBlock).where(UserModuleBlock.user_id == user_id))
        db.execute(delete(PasswordLink).where(PasswordLink.user_id == user_id))
        recovery.revoke_recovery(db, user)
        db.delete(user)
        db.flush()
        AuditService(db).record(
            current_user.organization_id, "user.deleted", "users", user_id=current_user.id,
        )
    except IntegrityError:
        # Alguien lo referenció entre la comprobación y el borrado.
        db.rollback()
        raise _CON_DATOS from None
    return {"message": "User deleted"}
