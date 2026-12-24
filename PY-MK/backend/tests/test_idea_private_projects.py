"""12-P-21. Solo el resumen sale del equipo, también con dos administradores de la misma línea."""
import pytest
from sqlalchemy import select

from app.db.models.area import Area
from app.db.models.business_line import BusinessLine
from app.db.models.lead import Lead
from app.db.models.project import Project
from app.db.models.project_idea import ProjectIdea
from app.db.models.project_member import ProjectMember
from app.db.models.service import Service
from app.db.seed_cartera_real import LEYENDA, LEYENDA_REPO, sembrar_cartera
from app.db.models.user import User
from app.modules.projects import etapas, github_sync
from tests.test_ideas_de_proyecto import API, URL, _crear, _ids, _org

pytestmark = pytest.mark.usefixtures("seed_data")


def test_restricted_conversion_and_access(db, http_client):
    c, e, other = http_client, _org(db), _org(db)
    me = e.h["sup"]
    admin = e.h["dev"]
    summary_path = f"{API}/projects/summaries/available"
    summary = "Evaluar una automatización con una prueba pequeña."
    idea = _crear(c, e, "sup", line_id=e.dev, problem="Detalle de uso interno", prompt="Solo equipo").json()
    convert = f"{URL}/{idea['id']}/convert"
    data = dict(project_type_id=e.tipo, service_id=e.servicio, admin_summary=summary,
                repository_url="https://github.com/demo/validacion.git")
    for bad in ["https://github.com/demo/..", "https://example.org/demo/validacion", "https://github.com/demo/a?q=1"]:
        assert c.post(convert, headers=me, json={**data, "repository_url": bad}).status_code == 422
    response = c.post(convert, headers=me, json=data)
    assert response.status_code == 201, response.text
    pid = response.json()["project_id"]
    assert c.post(convert, headers=me, json=data).status_code == 409
    url = f"{API}/projects/{pid}"
    tracking = f"{API}/tracking/projects/{pid}"
    view = c.get(tracking, headers=me).json()
    assert view["has_client"] is False
    assert view["can_manage_team"] is True
    assert c.get(url, headers=me).json()["description"] == "Detalle de uso interno"
    assert [r["url"] for r in c.get(f"{url}/repositories", headers=me).json()] == ["https://github.com/demo/validacion"]
    assert c.get(summary_path, headers=me).json() == []
    assert c.get(summary_path, headers=admin).json() == [{"name": idea["title"], "summary": summary}]
    assert c.get(summary_path, headers=e.h["sec"]).json() == []
    assert c.get(summary_path, headers=other.h["dev"]).json() == []
    assert c.get(summary_path, headers=e.h["colab"]).status_code == 403
    assert _ids(c, e, "dev") == []
    assert c.get(f"{API}/projects/", headers=admin).json() == []
    for route in (url, f"{url}/repositories", tracking, f"{tracking}/phases", f"{tracking}/phases/github"):
        assert c.get(route, headers=admin).status_code == 404, route
    assert c.put(url, headers=admin, json={"name": "Otro"}).status_code == 404
    assert c.get(f"{API}/project-members", headers=admin).json() == []
    assert c.get(url, headers=other.h["sup"]).status_code == 404
    assert c.get(url, headers=me).status_code == 200
    members = list(db.scalars(select(ProjectMember).where(ProjectMember.project_id == pid)))
    assert len(members) == 1 and db.get(User, members[0].user_id).full_name == "sup"
    uid = db.scalar(select(User.id).where(User.organization_id == e.org, User.full_name == "dev"))
    db.add(ProjectMember(user_id=uid, project_id=pid))
    db.commit()
    assert c.get(url, headers=admin).status_code == 200
    assert c.get(summary_path, headers=admin).json() == []
    assert c.put(url, headers=admin, json={"admin_summary": None}).status_code == 403
    assert c.put(url, headers=me, json={"admin_summary": None}).status_code == 200


def test_creator_keeps_access_and_legacy_conversion_still_works(db, http_client):
    e = _org(db)
    c = http_client
    for params in ({"admin_summary": ""}, {}):
        idea = _crear(c, e).json()
        result = c.post(f"{URL}/{idea['id']}/convert", headers=e.h["dev"],
                        json={**params, "service_id": e.servicio, "project_type_id": e.tipo})
        assert result.status_code == 201, result.text
        pid = result.json()["project_id"]
        assert c.get(f"{API}/projects/{pid}", headers=e.h["dev"]).status_code == 200
        assert idea["id"] in _ids(c, e, "dev")


def test_leyenda_private_seed_only_creates_the_chosen_project(db, http_client):
    e, other = _org(db), _org(db)

    def owner(org, name):
        return db.scalar(select(User.id).where(User.organization_id == org, User.full_name == name))

    uid = owner(e.org, "sup")
    service = db.get(Service, e.servicio)
    service.project_type_id = e.tipo
    db.commit()
    for invalid in ((owner(other.org, "sup"), e.servicio), (owner(e.org, "dev"), e.servicio),
                    (uid, other.servicio)):
        with pytest.raises(ValueError):
            sembrar_cartera(db, e.org, private_leyenda=invalid)
    assert db.scalar(select(ProjectIdea.id).where(ProjectIdea.organization_id == e.org)) is None

    selection = (uid, e.servicio)
    service.line_id = e.sec
    db.commit()
    with pytest.raises(ValueError, match="Desarrollo"):
        sembrar_cartera(db, e.org, private_leyenda=selection)
    service.line_id = e.dev
    db.commit()
    assert sembrar_cartera(db, e.org, private_leyenda=selection) == {"ideas": 1, "proyectos": 1, "prospectos": 0}
    assert sembrar_cartera(db, e.org, private_leyenda=selection) == {"ideas": 0, "proyectos": 0, "prospectos": 0}
    assert db.scalar(select(Lead.id).where(Lead.organization_id == e.org)) is None
    [idea] = db.scalars(select(ProjectIdea).where(ProjectIdea.organization_id == e.org)).all()
    assert (idea.title, idea.line_id, idea.service_id) == (LEYENDA, e.dev, e.servicio)
    [member] = db.scalars(select(ProjectMember).where(ProjectMember.project_id == idea.project_id)).all()
    assert (member.user_id, member.role_in_project) == (uid, "Responsable")

    path = f"{API}/projects/{idea.project_id}/repositories"
    [repo] = http_client.get(path, headers=e.h["sup"]).json()
    assert repo["url"] == LEYENDA_REPO
    for headers in (e.h["dev"], e.h["sec"], other.h["sup"]):
        assert http_client.get(path, headers=headers).status_code == 404
    available = f"{API}/projects/summaries/available"
    [summary] = http_client.get(available, headers=e.h["dev"]).json()
    assert summary == {"name": LEYENDA, "summary": "Juego de fútbol peruano para el navegador."}
    assert http_client.get(available, headers=e.h["sec"]).json() == []


def test_leyenda_uses_project_line_for_github_progress(db, http_client, monkeypatch):
    """Sin categoría comercial, la línea Dev sigue reconociendo el hito Desarrollo."""
    e = _org(db)
    service = db.get(Service, e.servicio)
    service.project_type_id = e.tipo
    service.category = None
    db.commit()
    owner = db.scalar(select(User.id).where(User.organization_id == e.org, User.full_name == "sup"))
    sembrar_cartera(db, e.org, private_leyenda=(owner, service.id))
    pid = db.scalar(select(ProjectIdea.project_id).where(ProjectIdea.organization_id == e.org))
    path = f"{API}/tracking/projects/{pid}"
    headers = e.h["sup"]

    def read(owner, repo):
        assert (owner, repo) == ("marksato13", "ninjadev-juego-leyenda-7")
        return None, [github_sync.Hito("Desarrollo", 16, 5)]

    monkeypatch.setattr(github_sync, "leer_repo", read)
    assert http_client.get(f"{path}/phases/github", headers=e.h["dev"]).status_code == 404
    preview = http_client.get(f"{path}/phases/github", headers=headers)
    assert preview.status_code == 200
    assert preview.json()["github_phases"] == {"implementacion": {"closed": 5, "total": 21, "percent": 24}}
    saved = http_client.post(f"{path}/phases/sync-github", headers=headers)
    assert saved.status_code == 200 and saved.json()["github_phases"] == preview.json()["github_phases"]
    view = http_client.get(path, headers=headers).json()
    assert view["line"] == "dev"
    phase = next(item for item in view["phases"] if item["key"] == "implementacion")
    assert (phase["label"], phase["percent"], phase["source"]) == ("Desarrollo", 24, "repo")


def test_phase_line_precedence(db):
    e = _org(db)
    service = db.get(Service, e.servicio)
    service.category = "desarrollo"
    db.flush()
    area = Area(business_line="dev")
    project = Project(line_id=1, line=BusinessLine(family="sec"), area=area, service_id=service.id)
    assert etapas.linea(db, project) == "infra"
    project.service_id = None
    project.line = BusinessLine(family="dev")
    area.business_line = "sec"
    assert etapas.linea(db, project) == "dev"
    project.line = BusinessLine(family=None)
    area.business_line = "dev"
    assert etapas.linea(db, project) == "infra"
    project.line_id = None
    project.line = None
    assert etapas.linea(db, project) == "dev"
