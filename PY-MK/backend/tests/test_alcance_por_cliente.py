"""El colaborador ve solo los clientes con los que tiene trabajo, y siempre queda un super_admin."""

from __future__ import annotations

from datetime import date, timedelta
from io import BytesIO
from types import SimpleNamespace
from uuid import uuid4

import pytest
from openpyxl import load_workbook

from app.common.alcance import ve_cliente
from app.core.security import create_access_token
from app.core.time_utils import utcnow
from app.db.models.architecture import ArchitectureModel
from app.db.models.audit import Audit
from app.db.models.audit_log import AuditLog
from app.db.models.client import Client
from app.db.models.client_contact import ClientContact
from app.db.models.client_profile import ClientProfile
from app.db.models.client_service import ClientService
from app.db.models.client_site import ClientSite
from app.db.models.collection_snapshot import CollectionSnapshot
from app.db.models.device import Device
from app.db.models.enums import FindingSeverity, RoleCode, TicketPriority, UserStatus
from app.db.models.integration import Integration
from app.db.models.organization import Organization
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.report import Report
from app.db.models.report_run import ReportRun
from app.db.models.risk import Risk, RiskAsset
from app.db.models.role import Role
from app.db.models.security_review import ReviewFinding, SecurityReview
from app.db.models.service import Service
from app.db.models.support_ticket import SupportTicket
from app.db.models.user import User
from app.db.models.work_order import Quote, WorkOrder, WorkRequest
from app.db.seed import seed_compliance_catalog
from tests.conftest import API

pytestmark = pytest.mark.usefixtures("seed_data")


def _org(db):
    o = Organization(name=f"A {uuid4().hex[:8]}", slug=f"a-{uuid4().hex[:8]}")
    db.add(o)
    db.commit()
    return o.id


def _usuario(db, org, rol):
    fila = db.query(Role).filter_by(code=rol.value).first()
    if fila is None:
        fila = Role(code=rol.value, name=rol.value)
        db.add(fila)
        db.flush()
    u = User(organization_id=org, role_id=fila.id, role_code=rol, full_name=rol.value,
             email=f"a-{uuid4().hex[:10]}@ninjasec.local", password_hash="x",
             status=UserStatus.ACTIVE, is_active=True)
    db.add(u)
    db.commit()
    return u


def _h(u):
    return {"Authorization": f"Bearer {create_access_token(u.email, extra={'role': u.role_code.value})}"}


def _cliente(db, org, nombre):
    """Un cliente con sede, contacto, servicio, dos equipos y un riesgo."""
    c = Client(organization_id=org, company_name=nombre)
    s = Service(organization_id=org, title="S", slug=f"s-{uuid4().hex[:8]}")
    db.add_all([c, s])
    db.flush()
    sede = ClientSite(client_id=c.id, name="Sede")
    integ = Integration(organization_id=org, client_id=c.id, connector_type="x", name="I", base_url="https://e.invalid")
    activo = RiskAsset(client_id=c.id, name="Activo", asset_type="hardware", confidentiality=1, integrity=1,
                       availability=1, business_value=1)
    db.add_all([sede, integ, activo, ClientContact(client_id=c.id, name="Contacto"),
                ClientService(client_id=c.id, service_id=s.id)])
    db.flush()
    por_sede = Device(hostname="sede", site_id=sede.id)
    por_integ = Device(hostname="integ", integration_id=integ.id)
    riesgo = Risk(client_id=c.id, asset_id=activo.id, title="R", likelihood=2, impact=2, inherent_score=4)
    db.add_all([por_sede, por_integ, riesgo])
    db.commit()
    return SimpleNamespace(id=c.id, sede=sede.id, integ=integ.id, activo=activo.id, riesgo=riesgo.id,
                           equipos={por_sede.id, por_integ.id}, por_sede=por_sede.id, por_integ=por_integ.id)


@pytest.fixture
def esc(db):
    org = _org(db)
    u = {r: _usuario(db, org, r) for r in RoleCode}
    mio, otro = _cliente(db, org, "Mío"), _cliente(db, org, "Otro")
    ajeno = _cliente(db, _org(db), "Ajeno")
    p = Project(organization_id=org, name="P", client_id=mio.id)
    db.add_all([p, Project(organization_id=org, name="Sin cliente"), ClientProfile(client_id=otro.id, user_id=u[RoleCode.CLIENT].id)])
    db.flush()
    db.add(ProjectMember(project_id=p.id, user_id=u[RoleCode.COLLABORATOR].id))
    db.commit()
    return SimpleNamespace(org=org, u=u, mio=mio, otro=otro, ajeno=ajeno)


def _ids(r, campo="id"):
    assert r.status_code == 200, r.text
    return {x[campo] for x in r.json()}


LISTAS = [("/clients/", "id"), ("/client-sites/", "client_id"), ("/client-contacts/", "client_id"),
          ("/client-services/", "client_id"), ("/risks/", "client_id"), ("/risks/assets", "client_id")]


@pytest.mark.parametrize("ruta,campo", LISTAS)
def test_listados(http_client, esc, ruta, campo):
    h = _h(esc.u[RoleCode.COLLABORATOR])
    assert _ids(http_client.get(API + ruta, headers=h), campo) == {esc.mio.id}
    for rol in (RoleCode.SUPER_ADMIN, RoleCode.ADMIN):
        assert _ids(http_client.get(API + ruta, headers=_h(esc.u[rol])), campo) == {esc.mio.id, esc.otro.id}
    r = http_client.get(API + ruta, params={"client_id": esc.otro.id}, headers=h)
    assert r.status_code == 404 or esc.otro.id not in _ids(r, campo)


def test_equipos(http_client, esc):
    h = _h(esc.u[RoleCode.COLLABORATOR])
    assert _ids(http_client.get(f"{API}/devices/", headers=h)) == esc.mio.equipos
    assert _ids(http_client.get(f"{API}/devices/", headers=_h(esc.u[RoleCode.ADMIN]))) == esc.mio.equipos | esc.otro.equipos
    assert _ids(http_client.get(f"{API}/devices/", headers=_h(esc.u[RoleCode.CLIENT]))) == esc.otro.equipos
    for e in esc.mio.equipos:
        assert http_client.get(f"{API}/devices/{e}", headers=h).status_code == 200
        assert http_client.get(f"{API}/device-configs", params={"device_id": e}, headers=h).status_code in (200, 307)


def _prohibidas(x, propio):
    cuerpo_riesgo = {"client_id": x.id, "asset_id": x.activo, "title": "Nuevo riesgo", "likelihood": 1, "impact": 1}
    return [
        ("GET", f"/clients/{x.id}", None), ("GET", f"/risks/{x.riesgo}", None),
        ("PUT", f"/risks/{x.riesgo}", {"title": "Cambiado"}), ("DELETE", f"/risks/{x.riesgo}", None),
        ("PUT", f"/risks/assets/{x.activo}", {"name": "Cambiado"}), ("DELETE", f"/risks/assets/{x.activo}", None),
        ("POST", "/risks/", cuerpo_riesgo), ("GET", f"/risks/heatmap?client_id={x.id}", None),
        ("GET", f"/devices/{x.por_sede}", None), ("GET", f"/devices/{x.por_integ}", None),
        ("PATCH", f"/devices/{x.por_sede}", {"hostname": "robado"}), ("DELETE", f"/devices/{x.por_integ}", None),
        ("PATCH", f"/devices/{propio.por_sede}", {"site_id": x.sede}),
        ("PATCH", f"/devices/{propio.por_sede}", {"integration_id": x.integ}),
        ("GET", f"/devices/topology?client_id={x.id}", None),
        ("GET", f"/devices/topology/export/pdf?client_id={x.id}", None),
        ("POST", f"/devices/{x.por_integ}/topology/deduce-connections", {"interfaces": [], "static_routes": []}),
        ("POST", "/devices/", {"hostname": "n", "site_id": x.sede}),
        ("POST", "/devices/", {"hostname": "n", "integration_id": x.integ}),
    ]


@pytest.mark.parametrize("cual", ["otro", "ajeno"])
def test_lo_que_no_es_suyo_responde_404(db, http_client, esc, cual):
    x, h = getattr(esc, cual), _h(esc.u[RoleCode.COLLABORATOR])
    raros = []
    for metodo, ruta, cuerpo in _prohibidas(x, esc.mio):
        r = http_client.request(metodo, API + ruta, json=cuerpo, headers=h)
        # 403: el rol no tiene esa acción con ningún cliente.
        if r.status_code not in (403, 404):
            raros.append((metodo, ruta, r.status_code, r.text[:120]))
    assert raros == []
    db.expire_all()
    assert db.get(Risk, x.riesgo).title == "R" and db.get(Device, x.por_sede).hostname == "sede"
    assert db.get(Device, esc.mio.por_sede).site_id == esc.mio.sede


def test_con_lo_suyo_sigue_trabajando(http_client, esc):
    x, h = esc.mio, _h(esc.u[RoleCode.COLLABORATOR])
    assert http_client.get(f"{API}/clients/{x.id}", headers=h).status_code == 200
    assert http_client.put(f"{API}/risks/{x.riesgo}", json={"title": "Mejor"}, headers=h).status_code == 200
    assert http_client.get(f"{API}/devices/topology", params={"client_id": x.id}, headers=h).status_code == 200
    r = http_client.post(f"{API}/risks/", headers=h, json={
        "client_id": x.id, "asset_id": x.activo, "title": "Otro riesgo", "likelihood": 1, "impact": 1})
    assert r.status_code == 201, r.text


def test_cada_tipo_de_trabajo_da_acceso(db, esc):
    """Proyecto, orden, ticket, revisión o auditoría: cualquiera basta, y solo a ese cliente."""
    for tipo in ("orden", "ticket", "revision", "auditoria"):
        u = _usuario(db, esc.org, RoleCode.COLLABORATOR)
        yo = SimpleNamespace(id=u.id, organization_id=esc.org, role="collaborator")
        x = esc.otro
        assert not ve_cliente(db, yo, x.id), tipo
        if tipo == "orden":
            s = WorkRequest(organization_id=esc.org, client_id=x.id, title="T")
            db.add(s)
            db.flush()
            q = Quote(organization_id=esc.org, request_id=s.id, number=f"C-{u.id}", valid_until=date.today())
            db.add(q)
            db.flush()
            fila = WorkOrder(organization_id=esc.org, quote_id=q.id, client_id=x.id, number=f"O-{u.id}", assigned_to=u.id)
        elif tipo == "ticket":
            fila = SupportTicket(organization_id=esc.org, client_id=x.id, title="T", priority=TicketPriority.LOW, assigned_to=u.id)
        elif tipo == "revision":
            fila = SecurityReview(organization_id=esc.org, client_id=x.id, integration_id=x.integ, reviewer_user_id=u.id)
        else:
            fila = Audit(organization_id=esc.org, client_id=x.id, code=f"A-{u.id}", title="T", framework="iso27001",
                         audit_type="internal", lead_auditor_id=u.id)
        db.add(fila)
        db.commit()
        assert ve_cliente(db, yo, x.id), tipo
        assert not ve_cliente(db, yo, esc.mio.id) and not ve_cliente(db, yo, esc.ajeno.id), tipo


def test_pertenecer_a_un_proyecto_ajeno_no_cruza_organizaciones(db, esc):
    u = esc.u[RoleCode.COLLABORATOR]
    p = Project(organization_id=db.get(Client, esc.ajeno.id).organization_id, name="X", client_id=esc.ajeno.id)
    db.add(p)
    db.flush()
    db.add(ProjectMember(project_id=p.id, user_id=u.id))
    db.commit()
    yo = SimpleNamespace(id=u.id, organization_id=esc.org, role="collaborator")
    assert not ve_cliente(db, yo, esc.ajeno.id) and not ve_cliente(db, yo, None)


def _trabajo(db, esc, x, responsable=None):
    """Un ticket, una revisión con hallazgo y una auditoría de ese cliente."""
    otro = esc.u[RoleCode.ADMIN].id
    t = SupportTicket(organization_id=esc.org, client_id=x.id, title="Ticket", priority=TicketPriority.LOW,
                      assigned_to=responsable)
    r = SecurityReview(organization_id=esc.org, client_id=x.id, integration_id=x.integ,
                       reviewer_user_id=responsable or otro)
    a = Audit(organization_id=esc.org, client_id=x.id, code=f"A-{uuid4().hex[:8]}", title="T", framework="iso27001",
              audit_type="internal", lead_auditor_id=otro)
    db.add_all([t, r, a])
    db.flush()
    h = ReviewFinding(review_id=r.id, severity=FindingSeverity.LOW, title="Hallazgo")
    db.add(h)
    db.commit()
    return SimpleNamespace(t=t.id, r=r.id, a=a.id, h=h.id)


def test_no_puede_abrirse_la_puerta(db, http_client, esc):
    """Ni creando trabajo del cliente ajeno ni asignándose el que ya hay."""
    u = esc.u[RoleCode.COLLABORATOR]
    h, x, w = _h(u), esc.otro, _trabajo(db, esc, esc.otro)
    intentos = [
        ("POST", "/support-tickets/", {"client_id": x.id, "title": "T", "priority": "low", "assigned_to": u.id}),
        ("PATCH", f"/support-tickets/{w.t}", {"assigned_to": u.id}),
        ("POST", f"/support-tickets/{w.t}/events", {"event_type": "note", "notes": "n"}),
        ("GET", f"/support-tickets/{w.t}", None),
        ("POST", f"/support-tickets/from-finding/{w.h}", {"priority": "low", "assigned_to": u.id}),
        ("POST", "/security-reviews/", {"client_id": x.id, "integration_id": x.integ, "reviewer_user_id": u.id,
                                        "scheduled_at": "2026-12-01T10:00:00"}),
        ("PATCH", f"/security-reviews/{w.r}", {"reviewer_user_id": u.id}),
        ("GET", f"/security-reviews/{w.r}", None),
        ("POST", f"/security-reviews/{w.r}/checklist", {"criteria": "c"}),
        ("POST", f"/security-reviews/{w.r}/findings", {"severity": "low", "title": "Hallazgo nuevo"}),
        ("POST", f"/security-reviews/{w.r}/recommendations", {"recommendation": "Hazlo"}),
        ("POST", f"/security-reviews/{w.r}/attachments", {"file_url": "https://e.invalid/a", "filename": "a"}),
        ("GET", f"/audits/{w.a}/plan-pdf", None),
        ("GET", f"/integrations/{x.integ}", None),
        ("POST", f"/integrations/{x.integ}/collect", None),
    ]
    raros = []
    for metodo, ruta, cuerpo in intentos:
        r = http_client.request(metodo, API + ruta, json=cuerpo, headers=h)
        if r.status_code != 404:
            raros.append((metodo, ruta, r.status_code, r.text[:160]))
    assert raros == []
    yo = SimpleNamespace(id=u.id, organization_id=esc.org, role="collaborator")
    db.expire_all()
    assert not ve_cliente(db, yo, x.id)


def test_solo_se_edita_la_revision_asignada(db, http_client, esc):
    """El colaborador ve la revisión de su cliente, pero solo añade contenido a la que tiene asignada."""
    from app.db.models.security_review import ReviewAttachment, ReviewChecklistItem, ReviewRecommendation

    u = esc.u[RoleCode.COLLABORATOR]
    ajena, suya = _trabajo(db, esc, esc.mio), _trabajo(db, esc, esc.mio, u.id)
    altas = [
        ("checklist", {"criteria": "c"}, ReviewChecklistItem),
        ("findings", {"severity": "low", "title": "Hallazgo nuevo"}, ReviewFinding),
        ("recommendations", {"recommendation": "Hazlo"}, ReviewRecommendation),
        ("attachments", {"file_url": "https://e.invalid/a", "filename": "a"}, ReviewAttachment),
    ]
    assert http_client.get(f"{API}/security-reviews/{ajena.r}", headers=_h(u)).status_code == 200
    for ruta, cuerpo, tabla in altas:
        def alta(revision, rol):
            return http_client.post(f"{API}/security-reviews/{revision}/{ruta}", json=cuerpo, headers=_h(esc.u[rol])).status_code

        antes = db.query(tabla).filter_by(review_id=ajena.r).count()
        assert alta(ajena.r, RoleCode.COLLABORATOR) == 403, ruta
        assert db.query(tabla).filter_by(review_id=ajena.r).count() == antes, ruta
        assert alta(suya.r, RoleCode.COLLABORATOR) == 201, ruta
        assert alta(ajena.r, RoleCode.ADMIN) == 201, ruta


def test_listados_de_trabajo(db, http_client, esc):
    u = esc.u[RoleCode.COLLABORATOR]
    mio, otro = _trabajo(db, esc, esc.mio, u.id), _trabajo(db, esc, esc.otro)
    h, ha, hc = _h(u), _h(esc.u[RoleCode.ADMIN]), _h(esc.u[RoleCode.CLIENT])
    for ruta, a, b in (("/support-tickets/", mio.t, otro.t), ("/security-reviews/", mio.r, otro.r),
                       ("/integrations/", esc.mio.integ, esc.otro.integ)):
        assert _ids(http_client.get(API + ruta, headers=h)) == {a}, ruta
        assert _ids(http_client.get(API + ruta, headers=ha)) == {a, b}, ruta
    # Ambos encargos corresponden a otro auditor, incluso el del cliente visible.
    assert _ids(http_client.get(f"{API}/audits/", headers=h)) == set()
    assert _ids(http_client.get(f"{API}/audits/", headers=ha)) == {mio.a, otro.a}
    assert http_client.get(f"{API}/audits/{mio.a}/plan-pdf", headers=h).status_code == 404
    assert _ids(http_client.get(f"{API}/support-tickets/", headers=hc)) == {otro.t}
    assert http_client.get(f"{API}/support-tickets/stats", headers=h).json()["total"] == 1
    assert http_client.get(f"{API}/support-tickets/stats", headers=ha).json()["total"] == 2
    for ruta, hoja_mio in (("/support-tickets/export-xlsx", 1), ("/security-reviews/export-xlsx", 1)):
        filas = []
        for cab in (h, ha):
            r = http_client.get(API + ruta, headers=cab)
            assert r.status_code == 200, r.text
            filas.append(load_workbook(BytesIO(r.content)).worksheets[0].max_row - 1)
        assert filas == [1, 2], ruta
    # Con lo suyo sigue trabajando.
    assert http_client.patch(f"{API}/support-tickets/{mio.t}", json={"title": "Otro"}, headers=h).status_code == 200
    assert http_client.get(f"{API}/security-reviews/{mio.r}", headers=h).status_code == 200
    r = http_client.post(f"{API}/support-tickets/from-finding/{mio.h}", json={"priority": "low"}, headers=h)
    assert r.status_code == 201, r.text


def test_from_finding_no_asigna_a_otra_organizacion(db, http_client, esc):
    w = _trabajo(db, esc, esc.mio)
    ajeno = _usuario(db, _org(db), RoleCode.ADMIN)
    r = http_client.post(f"{API}/support-tickets/from-finding/{w.h}", headers=_h(esc.u[RoleCode.ADMIN]),
                         json={"priority": "low", "assigned_to": ajeno.id})
    assert r.status_code == 404


def test_el_cliente_solo_ve_su_empresa(db, http_client, esc):
    vecino = _usuario(db, esc.org, RoleCode.CLIENT)
    db.add(ClientProfile(client_id=esc.mio.id, user_id=vecino.id))
    db.commit()
    w = _trabajo(db, esc, esc.mio)
    for u, propio in ((vecino, esc.mio), (esc.u[RoleCode.CLIENT], esc.otro)):
        assert _ids(http_client.get(f"{API}/clients/", headers=_h(u))) == {propio.id}
        assert _ids(http_client.get(f"{API}/devices/", headers=_h(u))) == propio.equipos
    for u, codigo in ((vecino, 200), (esc.u[RoleCode.CLIENT], 404)):
        assert http_client.get(f"{API}/support-tickets/{w.t}", headers=_h(u)).status_code == codigo


def test_resumenes_y_alertas(db, http_client, esc):
    """Lo agregado tampoco cuenta clientes ajenos: panel, alertas, informes, modelos y colecciones."""
    vieja = utcnow() - timedelta(days=90)
    u = esc.u[RoleCode.COLLABORATOR]
    ids = {}
    for x in (esc.mio, esc.otro):
        w = _trabajo(db, esc, x, u.id if x is esc.mio else None)
        db.get(SupportTicket, w.t).opened_at = vieja
        db.get(ReviewFinding, w.h).severity = FindingSeverity.CRITICAL
        db.get(Integration, x.integ).license_expires_at = date(2020, 1, 1)
        eq = db.get(Device, x.por_sede)
        eq.status, eq.criticality = "offline", "critical"
        m = ArchitectureModel(organization_id=esc.org, client_id=x.id, name="M", state="baseline")
        inf = Report(organization_id=esc.org, client_id=x.id, title="I", report_type="r")
        s = CollectionSnapshot(integration_id=x.integ, snapshot_type="s", raw_payload="{}", normalized_payload="{}")
        db.add_all([m, inf, s])
        db.flush()
        corrida = ReportRun(report_id=inf.id)
        db.add(corrida)
        db.commit()
        ids[x.id] = SimpleNamespace(w=w, m=m.id, inf=inf.id, s=s.id, corrida=corrida.id, alertas={
            ("support_ticket", w.t), ("review_finding", w.h), ("integration", x.integ), ("device", x.por_sede)})
    a, b = ids[esc.mio.id], ids[esc.otro.id]
    for cab, esperados in ((_h(u), [a]), (_h(esc.u[RoleCode.ADMIN]), [a, b]), (_h(esc.u[RoleCode.SUPER_ADMIN]), [a, b])):
        for ruta, campo in (("/architecture/models", "m"), ("/reports/", "inf"), ("/reports/runs", "corrida"), ("/collection/snapshots", "s")):
            assert _ids(http_client.get(API + ruta, headers=cab)) == {getattr(e, campo) for e in esperados}, ruta
        r = http_client.get(f"{API}/alerts/active", headers=cab).json()
        assert {(x["entity_type"], x["entity_id"]) for x in r} == set().union(*(e.alertas for e in esperados))
        d, n = http_client.get(f"{API}/dashboard/summary", headers=cab).json(), len(esperados)
        assert (d["reviews"]["total_scheduled"], d["findings"]["total"], d["tickets"]["total"],
                d["inventory"]["total_devices"], d["inventory"]["expired_licenses"]) == (n,) * 5
    h = _h(u)
    assert http_client.get(f"{API}/alerts/active", params={"client_id": esc.otro.id}, headers=h).json() == []
    assert http_client.get(f"{API}/architecture/models/{a.m}", headers=h).status_code == 200
    assert http_client.get(f"{API}/architecture/models/{b.m}", headers=h).status_code == 404


def test_lo_que_no_tiene_cliente_es_de_los_admins(db, http_client, esc):
    inf = Report(organization_id=esc.org, title="Interno", report_type="r")
    db.add(inf)
    db.commit()
    assert _ids(http_client.get(f"{API}/reports/", headers=_h(esc.u[RoleCode.ADMIN]))) == {inf.id}
    assert _ids(http_client.get(f"{API}/reports/", headers=_h(esc.u[RoleCode.COLLABORATOR]))) == set()


@pytest.mark.parametrize("ruta", ["/risk-scoring/hosts", "/vulnerability-inventory/devices", "/hardening/evaluate",
                                  "/hardening/summary", "/hardening/export/pdf", "/health-score", "/health-score/export/pdf",
                                  "/compliance/controls", "/compliance/soa"])
def test_analisis_por_cliente(db, http_client, esc, ruta):
    # Sin equipos ni integraciones con datos no sale ninguna consulta a internet.
    seed_compliance_catalog(db)
    h = _h(esc.u[RoleCode.COLLABORATOR])
    for x in (esc.otro, esc.ajeno):
        assert http_client.get(API + ruta, params={"client_id": x.id}, headers=h).status_code == 404
    assert http_client.get(API + ruta, params={"client_id": esc.mio.id}, headers=h).status_code == 200
    assert http_client.get(API + ruta, params={"client_id": esc.otro.id}, headers=_h(esc.u[RoleCode.ADMIN])).status_code == 200


def test_el_super_admin_ve_el_alcance_de_cada_persona(db, http_client, esc):
    u, h = esc.u[RoleCode.COLLABORATOR], _h(esc.u[RoleCode.SUPER_ADMIN])
    _trabajo(db, esc, esc.mio, u.id)
    # Un proyecto de otra organización no aparece aunque figure como miembro.
    p = Project(organization_id=esc.org, name="X", client_id=esc.ajeno.id)
    db.add(p)
    db.flush()
    db.add(ProjectMember(project_id=p.id, user_id=u.id))
    db.commit()
    url = f"{API}/business-lines/access/{{}}/clients"
    r = http_client.get(url.format(u.id), headers=h)
    assert r.status_code == 200, r.text
    assert r.json() == {"user_id": u.id, "all_clients": False, "clients": [
        {"id": esc.mio.id, "company_name": "Mío", "reasons": ["proyecto", "ticket", "revision"]}]}
    # Lo que muestra es lo que de verdad ve.
    assert _ids(http_client.get(f"{API}/clients/", headers=_h(u))) == {c["id"] for c in r.json()["clients"]}
    r = http_client.get(url.format(esc.u[RoleCode.ADMIN].id), headers=h).json()
    assert r["all_clients"] is True and r["clients"] == []
    ajeno = _usuario(db, _org(db), RoleCode.COLLABORATOR)
    for otro in (ajeno.id, esc.u[RoleCode.CLIENT].id, 999999):
        assert http_client.get(url.format(otro), headers=h).status_code == 404
    for rol in (RoleCode.ADMIN, RoleCode.COLLABORATOR, RoleCode.CLIENT):
        assert http_client.get(url.format(u.id), headers=_h(esc.u[rol])).status_code == 403


# --- Último super_admin ------------------------------------------------------


@pytest.fixture
def jefe(db):
    u = _usuario(db, _org(db), RoleCode.SUPER_ADMIN)
    return u, _h(u)


@pytest.mark.parametrize("cambio", [{"is_active": False}, {"role_code": "admin"}])
def test_el_ultimo_no_se_puede_quitar(db, http_client, jefe, cambio):
    u, h = jefe
    r = http_client.put(f"{API}/users/{u.id}", json=cambio, headers=h)
    assert r.status_code == 409 and "único super admin" in r.text
    db.expire_all()
    u = db.get(User, u.id)
    assert u.is_active and u.role_code == RoleCode.SUPER_ADMIN
    assert db.query(AuditLog).filter_by(organization_id=u.organization_id).count() == 0


def test_tampoco_borrarlo(db, http_client, jefe):
    u, h = jefe
    r = http_client.delete(f"{API}/users/{u.id}", headers=h)
    assert r.status_code == 409 and "único super admin" in r.text


@pytest.mark.parametrize("estado", [{"is_active": False}, {"status": UserStatus.INACTIVE}])
def test_uno_desactivado_no_cuenta(db, http_client, jefe, estado):
    u, h = jefe
    otro = _usuario(db, u.organization_id, RoleCode.SUPER_ADMIN)
    for k, v in estado.items():
        setattr(otro, k, v)
    db.commit()
    assert http_client.put(f"{API}/users/{u.id}", json={"is_active": False}, headers=h).status_code == 409
    # Y al desactivado sí se le puede cambiar el rol.
    assert http_client.put(f"{API}/users/{otro.id}", json={"role_code": "admin"}, headers=h).status_code == 200


def test_el_de_otra_organizacion_no_cuenta(db, http_client, jefe):
    u, h = jefe
    _usuario(db, _org(db), RoleCode.SUPER_ADMIN)
    assert http_client.put(f"{API}/users/{u.id}", json={"role_code": "admin"}, headers=h).status_code == 409


def test_con_dos_si_se_puede(db, http_client, jefe):
    u, h = jefe
    _usuario(db, u.organization_id, RoleCode.SUPER_ADMIN)
    assert http_client.put(f"{API}/users/{u.id}", json={"role_code": "admin"}, headers=h).status_code == 200


def test_editar_otros_datos_no_se_bloquea(db, http_client, jefe):
    u, h = jefe
    r = http_client.put(f"{API}/users/{u.id}", headers=h, json={
        "full_name": "Nombre", "is_active": True, "role_code": "super_admin", "job_title": None})
    assert r.status_code == 200 and r.json()["full_name"] == "Nombre"


def test_los_nulos_no_rompen(db, http_client, jefe):
    u, h = jefe
    r = http_client.put(f"{API}/users/{u.id}", json={"full_name": None, "is_active": None, "role_code": None}, headers=h)
    assert r.status_code == 200 and r.json()["full_name"] == "super_admin" and r.json()["is_active"]
