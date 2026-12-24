"""30-P1: las credenciales de las consolas se cifran y no vuelven a salir."""

from uuid import uuid4

import pytest
from cryptography.fernet import Fernet
from sqlalchemy import select

from app.core.config import settings
from app.db.models.audit_log import AuditLog
from app.db.models.client import Client
from app.db.models.integration import Integration
from app.db.models.organization import Organization
from app.modules.integrations.services.credenciales import CredencialesNoDisponibles, cifrar, descifrar

API = "/api/v1/integrations"
SECRETO = "valor-inventado-de-prueba"


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(autouse=True)
def clave(monkeypatch):
    valor = Fernet.generate_key().decode()
    monkeypatch.setattr(settings, "credentials_keys", valor)
    return valor


def _consola(db, org_id):
    cliente = Client(organization_id=org_id, company_name=f"Credenciales {uuid4().hex[:6]}")
    db.add(cliente)
    db.flush()
    consola = Integration(organization_id=org_id, client_id=cliente.id, connector_type="Wazuh",
                          name="Wazuh", base_url="https://wazuh.example.test")
    db.add(consola)
    db.commit()
    return consola


def _guardar(http_client, token, consola_id, **cuerpo):
    return http_client.put(f"{API}/{consola_id}/credentials", headers=_auth(token),
                           json={"username": " lector ", "secret": SECRETO, **cuerpo})


def _acciones(db, consola_id):
    return list(db.scalars(select(AuditLog.action).where(
        AuditLog.entity_type == "integrations", AuditLog.entity_id == str(consola_id),
        AuditLog.action.like("integration.credentials%")).order_by(AuditLog.id)))


def test_se_guarda_cifrada_y_ninguna_respuesta_la_devuelve(db, http_client, admin_token, seed_data):
    consola = _consola(db, seed_data["org"].id)
    res = _guardar(http_client, admin_token, consola.id)
    assert res.status_code == 200, res.text
    assert res.json()["credentials_updated_at"]

    db.refresh(consola)
    assert SECRETO not in consola.credentials_encrypted
    assert descifrar(consola.id, consola.credentials_encrypted) == ("lector", SECRETO)

    ficha = http_client.get(f"{API}/{consola.id}", headers=_auth(admin_token))
    lista = http_client.get(f"{API}/", headers=_auth(admin_token))
    for respuesta in (res, ficha, lista):
        assert SECRETO not in respuesta.text
        assert consola.credentials_encrypted not in respuesta.text
    registro = db.scalar(select(AuditLog).where(
        AuditLog.action == "integration.credentials_saved", AuditLog.entity_id == str(consola.id)))
    assert registro.metadata_json is None


@pytest.mark.parametrize("claves", ["", " , ", "no-es-una-clave"])
def test_sin_clave_valida_no_se_guarda_nada(db, http_client, admin_token, seed_data, monkeypatch, claves):
    monkeypatch.setattr(settings, "credentials_keys", claves)
    consola = _consola(db, seed_data["org"].id)
    res = _guardar(http_client, admin_token, consola.id)
    assert res.status_code == 503
    assert SECRETO not in res.text
    db.refresh(consola)
    assert (consola.credentials_encrypted, _acciones(db, consola.id)) == (None, [])


def test_una_credencial_rechazada_no_se_repite_en_el_error(db, http_client, admin_token, seed_data):
    consola = _consola(db, seed_data["org"].id)
    res = _guardar(http_client, admin_token, consola.id, secret=SECRETO * 200)
    assert res.status_code == 422
    assert SECRETO not in res.text


def test_cambiar_la_direccion_retira_la_credencial(db, http_client, admin_token, seed_data):
    consola = _consola(db, seed_data["org"].id)
    _guardar(http_client, admin_token, consola.id)

    def editar(**cambios):
        res = http_client.patch(f"{API}/{consola.id}", headers=_auth(admin_token), json=cambios)
        assert res.status_code == 200, res.text
        return res.json()["credentials_updated_at"]

    assert editar(name="Otro nombre", base_url="https://wazuh.example.test")
    assert editar(base_url="https://otra.example.test") is None
    db.refresh(consola)
    assert consola.credentials_encrypted is None
    assert _acciones(db, consola.id) == ["integration.credentials_saved", "integration.credentials_removed"]


def test_quitarla_dos_veces_solo_se_registra_una(db, http_client, admin_token, seed_data):
    consola = _consola(db, seed_data["org"].id)
    _guardar(http_client, admin_token, consola.id)
    for _ in range(2):
        res = http_client.delete(f"{API}/{consola.id}/credentials", headers=_auth(admin_token))
        assert (res.status_code, res.json()["credentials_updated_at"]) == (200, None)
    assert _acciones(db, consola.id) == ["integration.credentials_saved", "integration.credentials_removed"]


def test_solo_administracion_y_solo_en_su_organizacion(db, http_client, admin_token, seed_data):
    login = http_client.post("/api/v1/auth/login", json={"email": seed_data["collab"].email, "password": "testpassword123"})
    colaborador = login.json()["access_token"]
    otra = Organization(name="Otra credenciales", slug=f"otra-{uuid4().hex[:8]}")
    db.add(otra)
    db.flush()
    propia, ajena = _consola(db, seed_data["org"].id), _consola(db, otra.id)
    for token, consola, esperado in ((colaborador, propia, 403), (admin_token, ajena, 404)):
        assert _guardar(http_client, token, consola.id).status_code == esperado
        borrar = http_client.delete(f"{API}/{consola.id}/credentials", headers=_auth(token))
        assert borrar.status_code == esperado


def test_rotar_la_clave_y_no_servir_en_otra_consola(clave, monkeypatch):
    cifrado = cifrar(7, None, SECRETO)
    with pytest.raises(CredencialesNoDisponibles):
        descifrar(8, cifrado)
    nueva = Fernet.generate_key().decode()
    monkeypatch.setattr(settings, "credentials_keys", f"{nueva}, {clave}")
    assert descifrar(7, cifrado) == (None, SECRETO)
    monkeypatch.setattr(settings, "credentials_keys", nueva)
    with pytest.raises(CredencialesNoDisponibles):
        descifrar(7, cifrado)
