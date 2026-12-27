"""Las cuentas con el formato antiguo de contraseña pasan al actual al entrar."""

from __future__ import annotations

import hashlib

import pytest
from sqlalchemy import update

from app.core.security import formato_antiguo, hash_password, verify_password
from app.db.models.user import User
from app.modules.auth.services import auth_service
from tests.test_enlace_contrasena import AD, NUEVA, VIEJA, _login, e  # noqa: F401

pytestmark = pytest.mark.usefixtures("seed_data")


def _antigua(db, user_id):
    guardada = hashlib.sha256(VIEJA.encode()).hexdigest()
    user = db.get(User, user_id)
    user.password_hash = guardada
    db.commit()
    return user, guardada


def test_al_entrar_se_guarda_en_el_formato_actual(db, http_client, e):  # noqa: F811
    user, _ = _antigua(db, e.u[AD])
    version = user.token_version
    assert _login(http_client, e.c[AD], VIEJA).status_code == 200
    db.refresh(user)
    assert not formato_antiguo(user.password_hash) and verify_password(VIEJA, user.password_hash)
    # Es la misma contraseña: las demás sesiones siguen abiertas.
    assert user.token_version == version and user.last_login_at is not None
    guardada = user.password_hash
    assert _login(http_client, e.c[AD], VIEJA).status_code == 200
    db.refresh(user)
    assert user.password_hash == guardada


def test_con_contrasena_equivocada_no_cambia_nada(db, http_client, e):  # noqa: F811
    user, guardada = _antigua(db, e.u[AD])
    assert _login(http_client, e.c[AD], NUEVA).status_code == 401
    # Conocer lo guardado tampoco sirve para entrar.
    assert _login(http_client, e.c[AD], guardada).status_code == 401
    db.refresh(user)
    assert user.password_hash == guardada


def test_no_pisa_un_cambio_de_contrasena_simultaneo(db, http_client, e, monkeypatch):  # noqa: F811
    user, _ = _antigua(db, e.u[AD])
    otra = hash_password(NUEVA)

    def cambia_entre_medias(clave):
        db.execute(update(User).where(User.id == user.id).values(password_hash=otra)
                   .execution_options(synchronize_session=False))
        db.commit()
        return hash_password(clave)

    monkeypatch.setattr(auth_service, "hash_password", cambia_entre_medias)
    auth_service.AuthService(db).authenticate(e.c[AD], VIEJA)
    db.refresh(user)
    assert user.password_hash == otra
