"""Una revision de seguridad no puede apuntar a datos de otra organizacion.

Revision adversarial con Codex (2026-11-25): POST /security-reviews/ aceptaba
`client_id` e `integration_id` ajenos, y el PDF de la revision exportaba el nombre y
el sector de ese cliente. Lo ajeno responde 404, igual que lo inexistente.
"""

from uuid import uuid4

import pytest

from app.db.models.client import Client
from app.db.models.integration import Integration
from app.db.models.organization import Organization
from app.db.models.security_review import SecurityReview
from tests.conftest import API


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def _cliente_con_integracion(db, organization_id: int, etiqueta: str) -> dict:
    sufijo = uuid4().hex[:8]
    cliente = Client(organization_id=organization_id, company_name=f"{etiqueta} {sufijo}")
    db.add(cliente)
    db.flush()
    integracion = Integration(
        organization_id=organization_id,
        client_id=cliente.id,
        connector_type="manual",
        name=f"Integracion {etiqueta} {sufijo}",
        base_url="https://ejemplo.invalid",
    )
    db.add(integracion)
    db.commit()
    return {"cliente": cliente, "integracion": integracion}


@pytest.fixture
def ajena(db):
    sufijo = uuid4().hex[:8]
    org = Organization(name=f"Ajena {sufijo}", slug=f"ajena-{sufijo}")
    db.add(org)
    db.commit()
    return _cliente_con_integracion(db, org.id, "Ajeno")


@pytest.fixture
def propia(db, seed_data):
    return _cliente_con_integracion(db, seed_data["org"].id, "Propio")


def _crear(http_client, token, cliente_id, integracion_id, **extra):
    return http_client.post(
        f"{API}/security-reviews/",
        json={"client_id": cliente_id, "integration_id": integracion_id, **extra},
        headers=_auth(token),
    )


def test_con_cliente_e_integracion_propios_se_crea(http_client, admin_token, propia):
    r = _crear(http_client, admin_token, propia["cliente"].id, propia["integracion"].id)
    assert r.status_code == 201, r.text


def test_con_cliente_ajeno_da_404_y_no_crea_nada(http_client, admin_token, ajena, propia, db):
    antes = db.query(SecurityReview).count()
    r = _crear(http_client, admin_token, ajena["cliente"].id, propia["integracion"].id)
    assert r.status_code == 404, r.text
    assert db.query(SecurityReview).count() == antes


def test_con_integracion_ajena_da_404(http_client, admin_token, ajena, propia):
    r = _crear(http_client, admin_token, propia["cliente"].id, ajena["integracion"].id)
    assert r.status_code == 404, r.text


def test_con_revisor_de_otra_organizacion_da_404(http_client, admin_token, propia, db, seed_data):
    from app.db.models.enums import RoleCode, UserStatus
    from app.db.models.user import User

    sufijo = uuid4().hex[:8]
    org = Organization(name=f"Ajena {sufijo}", slug=f"ajena-{sufijo}")
    db.add(org)
    db.flush()
    intruso = User(
        organization_id=org.id,
        role_id=seed_data["collab"].role_id,
        full_name="Intruso",
        email=f"intruso-{sufijo}@example.com",
        password_hash="x",
        role_code=RoleCode.COLLABORATOR,
        status=UserStatus.ACTIVE,
        is_active=True,
    )
    db.add(intruso)
    db.commit()
    r = _crear(
        http_client,
        admin_token,
        propia["cliente"].id,
        propia["integracion"].id,
        reviewer_user_id=intruso.id,
    )
    assert r.status_code == 404, r.text

# --- Lo que se añade a una revision tambien debe ser de la misma organizacion ---


@pytest.fixture
def revision(http_client, admin_token, propia):
    r = _crear(http_client, admin_token, propia["cliente"].id, propia["integracion"].id)
    assert r.status_code == 201, r.text
    return r.json()["id"]


@pytest.fixture
def intruso(db, seed_data, ajena):
    from app.db.models.enums import RoleCode, UserStatus
    from app.db.models.user import User

    persona = User(
        organization_id=ajena["cliente"].organization_id,
        role_id=seed_data["collab"].role_id,
        full_name="Intruso",
        email=f"intruso-{uuid4().hex[:8]}@example.com",
        password_hash="x",
        role_code=RoleCode.COLLABORATOR,
        status=UserStatus.ACTIVE,
        is_active=True,
    )
    db.add(persona)
    db.commit()
    return persona.id


def _hallazgo_de(db, organization_id: int, cliente, integracion) -> int:
    from app.db.models.enums import FindingSeverity
    from app.db.models.security_review import ReviewFinding

    otra = SecurityReview(organization_id=organization_id, client_id=cliente.id, integration_id=integracion.id)
    db.add(otra)
    db.flush()
    hallazgo = ReviewFinding(review_id=otra.id, severity=FindingSeverity.LOW, title="De otra revision")
    db.add(hallazgo)
    db.commit()
    return hallazgo.id


ADJUNTO = {"file_url": "https://ejemplo.invalid/a.pdf", "filename": "a.pdf"}


@pytest.mark.parametrize("ruta, base", [("recommendations", {"recommendation": "Cerrar"}), ("attachments", ADJUNTO)])
@pytest.mark.parametrize("duenia", ["ajena", "propia"])
def test_hallazgo_de_otra_revision_da_404(http_client, admin_token, db, revision, ajena, propia, ruta, base, duenia):
    origen = {"ajena": ajena, "propia": propia}[duenia]
    hallazgo = _hallazgo_de(db, origen["cliente"].organization_id, origen["cliente"], origen["integracion"])
    r = http_client.post(f"{API}/security-reviews/{revision}/{ruta}",
                         json={**base, "finding_id": hallazgo}, headers=_auth(admin_token))
    assert r.status_code == 404, r.text


def test_recomendacion_con_responsable_ajeno_da_404(http_client, admin_token, revision, intruso):
    r = http_client.post(f"{API}/security-reviews/{revision}/recommendations",
                         json={"recommendation": "Cerrar", "owner_user_id": intruso}, headers=_auth(admin_token))
    assert r.status_code == 404, r.text


@pytest.mark.parametrize("extra", [
    {"recommendation": "Cerrar", "recommendation_owner_user_id": "X"},
    {"create_ticket": True, "ticket_priority": "high", "ticket_assigned_to": "X"},
])
def test_hallazgo_con_responsable_ajeno_da_404_y_no_guarda_nada(http_client, admin_token, db, revision, intruso, extra):
    from app.db.models.security_review import ReviewFinding

    cuerpo = {"severity": "high", "title": "Puerto abierto", **{k: intruso if v == "X" else v for k, v in extra.items()}}
    r = http_client.post(f"{API}/security-reviews/{revision}/findings", json=cuerpo, headers=_auth(admin_token))
    assert r.status_code == 404, r.text
    assert db.query(ReviewFinding).filter(ReviewFinding.review_id == revision).count() == 0


def test_con_hallazgo_y_responsable_propios_se_guarda(http_client, admin_token, seed_data, revision):
    yo, sesion = seed_data["collab"].id, _auth(admin_token)
    r = http_client.post(f"{API}/security-reviews/{revision}/findings", headers=sesion, json={
        "severity": "high", "title": "Puerto abierto", "recommendation": "Cerrar", "recommendation_owner_user_id": yo,
        "create_ticket": True, "ticket_priority": "high", "ticket_assigned_to": yo})
    assert r.status_code == 201, r.text
    hallazgo = r.json()["id"]
    for ruta, cuerpo in (("recommendations", {"recommendation": "Revisar", "owner_user_id": yo}), ("attachments", ADJUNTO)):
        r = http_client.post(f"{API}/security-reviews/{revision}/{ruta}",
                             json={**cuerpo, "finding_id": hallazgo}, headers=sesion)
        assert r.status_code == 201, r.text


@pytest.mark.parametrize("severidad", ["critical", "high"])
@pytest.mark.parametrize(("extra", "motivo"), [
    ({}, "necesita una recomendación o un ticket"),
    ({"recommendation": "   "}, "necesita una recomendación o un ticket"),
    ({"create_ticket": True}, "Falta la prioridad del ticket"),
])
def test_un_hallazgo_grave_sin_seguimiento_se_rechaza_y_dice_por_que(
    http_client, admin_token, revision, severidad, extra, motivo,
):
    r = http_client.post(f"{API}/security-reviews/{revision}/findings", headers=_auth(admin_token),
                         json={"severity": severidad, "title": "Puerto abierto", **extra})
    assert r.status_code == 422, r.text
    assert motivo in r.json()["detail"]
