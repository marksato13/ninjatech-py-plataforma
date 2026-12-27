"""Avance de etapas leído de GitHub. Sin red: `leer_repo` se sustituye.

Lo importante: qué hito es de qué etapa, que lo puesto a mano siga ganando, que sin la app
configurada no se toque nada y que solo un admin lo dispare.
"""

from __future__ import annotations

import base64
import json

import httpx
import pytest

from app.db.models.project_phase import ProjectPhase
from app.db.models.project_repository import ProjectRepository
from app.db.models.repository_access_request import RepositoryAccessRequest
from app.modules.projects import github_sync
from app.modules.projects.github_sync import Hito, conteos, repo_de
from tests.test_seguimiento import API, _auth, mundo, org, ver  # noqa: F401  (fixtures)


@pytest.fixture(autouse=True)
def limpio(db):
    yield
    db.query(ProjectPhase).delete()
    db.query(RepositoryAccessRequest).delete()
    db.query(ProjectRepository).delete()
    db.commit()


def _repo(db, org, pid, url="https://github.com/acme/app"):
    db.add(ProjectRepository(organization_id=org.id, project_id=pid, name="app", url=url))
    db.commit()


def sync(http_client, headers, pid):
    return http_client.post(f"{API}/tracking/projects/{pid}/phases/sync-github", headers=headers)


@pytest.mark.parametrize("url,esperado", [
    ("https://github.com/marksato13/ninjasec-platform", ("marksato13", "ninjatech-py-plataforma")),
    ("https://GitHub.com/Marksato13/NinjaSec-Platform.git/", ("marksato13", "ninjatech-py-plataforma")),
    ("https://github.com/marksato13/py-00", ("marksato13", "ninjatech-py-plataforma")),
    ("https://github.com/Marksato13/NinjaTech-Py-Plataforma", ("marksato13", "ninjatech-py-plataforma")),
    ("https://github.com/marksato13/leyenda-7", ("marksato13", "ninjadev-juego-leyenda-7")),
    ("https://github.com/marksato13/ninjadev-juego-leyenda-7", ("marksato13", "ninjadev-juego-leyenda-7")),
    ("https://github.com/marksato13/ninjasec-programacion-produccion",
     ("marksato13", "ninjadev-py-programacion-produccion")),
    ("https://github.com/marksato13/jur-automatizacion-bim", ("marksato13", "ninjaauto-bim")),
    ("https://github.com/marksato13/ninjaauto-py-bim-jur", ("marksato13", "ninjaauto-bim")),
    ("https://github.com/otra/py-00", ("otra", "py-00")),
    ("https://github.com/otra/leyenda-7", ("otra", "leyenda-7")),
    ("https://github.com/otra/ninjasec-platform", ("otra", "ninjasec-platform")),
    ("https://github.com/marksato13/ninjasec-platform-privado", ("marksato13", "ninjasec-platform-privado")),
    ("https://github.com/marksato13/..", None),
    ("https://github.com/acme/app.git", ("acme", "app")),
    ("https://github.com/acme/app/", ("acme", "app")),
    ("https://gitlab.com/acme/app", None),
    ("http://github.com/acme/app", None),
    ("https://github.com/acme/app/tree/main", None),
])
def test_solo_se_aceptan_repositorios_de_github(url, esperado):
    assert repo_de(url) == esperado


def test_el_manifiesto_dice_que_hito_es_de_que_etapa():
    hitos = [Hito("Sprint A", 1, 3), Hito("Diseño", 5, 5)]
    c = conteos({"etapas": {"implementacion": {"hito": "sprint a"}}}, hitos, {"planificacion": "Diseño"})
    assert c["implementacion"] == (3, 4)
    # Sin declararla en el manifiesto, la etapa se busca por su nombre, sin tildes ni mayúsculas.
    assert c["planificacion"] == (5, 10)


def test_sin_manifiesto_se_busca_por_nombre_o_clave():
    c = conteos(None, [Hito("DIAGNOSTICO", 0, 2), Hito("Otra cosa", 1, 1), Hito("Vacío", 0, 0)], {})
    assert c == {"diagnostico": (2, 2)}


@pytest.mark.parametrize("pages", [1, 2, 3, 4])
def test_milestone_read_requires_all_pages(monkeypatch, pages):
    calls = []

    def respond(request):
        if request.url.path.endswith("/contents/ninjatech.json"):
            return httpx.Response(404)
        page = int(request.url.params["page"])
        calls.append(page)
        headers = {}
        if page < pages:
            headers["Link"] = f'<https://api.github.com/repos/acme/app/milestones?page={page+1}>; rel="next"'
        return httpx.Response(200, json=[{"title": f"Etapa {page}", "closed_issues": 1, "open_issues": 1}],
                              headers=headers)

    client = httpx.Client(transport=httpx.MockTransport(respond))
    monkeypatch.setattr(github_sync.httpx, "Client", lambda **_: client)
    monkeypatch.setattr(github_sync, "_token", lambda *_: "prueba")
    if pages > 3:
        with pytest.raises(ValueError, match="hitos"):
            github_sync.leer_repo("acme", "app")
    else:
        manifest, milestones = github_sync.leer_repo("acme", "app")
        assert manifest is None
        assert milestones == [Hito(f"Etapa {i}", 1, 1) for i in range(1, pages + 1)]
    assert calls == list(range(1, min(pages, 3) + 1))


@pytest.mark.parametrize(("field", "value"), [
    ("open_issues", -1),
    ("closed_issues", -1),
    ("open_issues", False),
    ("closed_issues", True),
    ("open_issues", "5"),
    ("closed_issues", 2.5),
    ("title", "   "),
])
def test_invalid_milestone_is_never_a_partial_count(monkeypatch, field, value):
    good = {"title": "Desarrollo", "open_issues": 16, "closed_issues": 5}

    def respond(request):
        if request.url.path.endswith("/contents/ninjatech.json"):
            return httpx.Response(404)
        return httpx.Response(200, json=[good, {**good, field: value}])

    client = httpx.Client(transport=httpx.MockTransport(respond))
    monkeypatch.setattr(github_sync.httpx, "Client", lambda **_: client)
    monkeypatch.setattr(github_sync, "_token", lambda *_: "prueba")
    with pytest.raises(ValueError, match="Hito"):
        github_sync.leer_repo("acme", "app")


def test_bad_github_count_preserves_percentage_and_sync_date(db, http_client, mundo, org, monkeypatch):
    pid, headers = mundo["p_dev"], mundo["h"]
    _repo(db, org, pid, "https://github.com/acme/juego")
    milestone = {"title": "Desarrollo", "open_issues": 16, "closed_issues": 5}

    def respond(request):
        if request.url.path.endswith("/contents/ninjatech.json"):
            return httpx.Response(404)
        return httpx.Response(200, json=[milestone])

    def saved_progress(result):
        phase = next(p for p in result["phases"] if p["key"] == "implementacion")
        return phase["repo_percent"], phase["repo_synced_at"]

    original = httpx.Client
    monkeypatch.setattr(github_sync.httpx, "Client",
                        lambda **kw: original(transport=httpx.MockTransport(respond), **kw))
    monkeypatch.setattr(github_sync, "_token", lambda *_: "prueba")
    before = saved_progress(sync(http_client, headers, pid).json())
    assert before[0] == 24 and before[1]
    milestone["closed_issues"] = False
    broken = sync(http_client, headers, pid)
    assert broken.status_code == 200
    assert broken.json()["repositories"][0]["status"] == "error"
    assert broken.json()["github_phases"] == {}
    assert saved_progress(broken.json()) == before
    milestone["closed_issues"] = 0
    assert saved_progress(sync(http_client, headers, pid).json())[0] == 0


def test_failed_manifest_read_is_not_a_missing_file(monkeypatch):
    def respond(request):
        if request.url.path.endswith("/contents/ninjatech.json"):
            return httpx.Response(503)
        return httpx.Response(200, json=[])

    client = httpx.Client(transport=httpx.MockTransport(respond))
    monkeypatch.setattr(github_sync.httpx, "Client", lambda **_: client)
    monkeypatch.setattr(github_sync, "_token", lambda *_: "prueba")
    with pytest.raises(httpx.HTTPStatusError):
        github_sync.leer_repo("acme", "app")


@pytest.mark.parametrize("invalid", ["manifest", "milestone"])
def test_incomplete_data_cannot_replace_progress(monkeypatch, invalid):
    def respond(request):
        if request.url.path.endswith("/contents/ninjatech.json"):
            if invalid == "manifest":
                return httpx.Response(200, json={"content": "eA==", "encoding": "base64"})
            return httpx.Response(404)
        return httpx.Response(200, json=[{"title": "Diagnóstico", "open_issues": 3}])

    client = httpx.Client(transport=httpx.MockTransport(respond))
    monkeypatch.setattr(github_sync.httpx, "Client", lambda **_: client)
    monkeypatch.setattr(github_sync, "_token", lambda *_: "prueba")
    with pytest.raises(ValueError):
        github_sync.leer_repo("acme", "app")


def test_leer_issues_pagina_y_excluye_pull_requests(monkeypatch):
    paginas = []

    def responder(request):
        assert request.url.path == "/repos/acme/app/issues"
        assert request.url.params["state"] == "all"
        pagina = request.url.params["page"]
        paginas.append(pagina)
        if pagina == "1":
            return httpx.Response(200, json=[{"number": 10, "pull_request": {}}], headers={
                "Link": '<https://api.github.com/repos/acme/app/issues?page=2>; rel="next"',
            })
        return httpx.Response(200, json=[{
            "number": 11, "title": "Preparar requisitos", "state": "closed",
            "assignees": [{"login": "dev-a"}, {"login": "dev-b"}],
            "milestone": {"title": "Descubrimiento"},
        }])

    cliente = httpx.Client(transport=httpx.MockTransport(responder))
    monkeypatch.setattr(github_sync.httpx, "Client", lambda **_: cliente)
    monkeypatch.setattr(github_sync, "_token", lambda *_: "prueba")
    assert github_sync.leer_issues("acme", "app") == [
        github_sync.Issue(11, "Preparar requisitos", True, ("dev-a", "dev-b"), "Descubrimiento"),
    ]
    assert paginas == ["1", "2"]


@pytest.mark.parametrize("config,expected", [
    ({}, "in_progress"),
    ({"etiqueta_en_curso": "En revisión"}, "pending"),
    ({"etiqueta_en_curso": "  en CURSO  "}, "in_progress"),
    ({"etiqueta_en_curso": ""}, "pending"),
    ({"etiqueta_en_curso": False}, "pending"),
])
def test_personal_issue_progress_labels(monkeypatch, config, expected):
    content = base64.b64encode(json.dumps({
        "tareas": {"habilitadas": True, **config},
    }).encode()).decode()
    calls = []

    def respond(request):
        assert request.method == "GET"
        calls.append(request.url.path)
        if request.url.path.endswith("/collaborators/dev-a"):
            return httpx.Response(204)
        if request.url.path.endswith("/contents/ninjatech.json"):
            return httpx.Response(200, json={"content": content, "encoding": "base64"})
        assert request.url.path.endswith("/issues")
        item = {"title": "Revisar", "assignees": [{"login": "dev-a"}], "state": "open"}
        return httpx.Response(200, json=[
            {**item, "number": 1, "labels": [None, {}, {"name": "EN CURSO"}]},
            {**item, "number": 2, "labels": [{"name": "En curso"}], "state": "closed"},
            {**item, "number": 3, "labels": [{"name": "No está en curso"}]},
            {**item, "number": 4, "labels": ["en curso"]},
            {**item, "number": 5, "labels": [{"name": "En revisión"}]},
            {**item, "number": 6, "labels": None},
            {**item, "number": 7, "labels": ["En curso"], "assignees": []},
            {**item, "number": 8, "labels": ["En curso"], "pull_request": {}},
        ])

    client = httpx.Client(transport=httpx.MockTransport(respond))
    monkeypatch.setattr(github_sync.httpx, "Client", lambda **_: client)
    monkeypatch.setattr(github_sync, "_token", lambda *_: "prueba")
    issues = github_sync.leer_issues("acme", "app", github_user="dev-a")
    assert [(i.numero, i.status) for i in issues] == [
        (1, expected), (2, "done"), (3, "pending"), (4, expected),
        (5, "in_progress" if config.get("etiqueta_en_curso") == "En revisión" else "pending"),
        (6, "pending"),
    ]
    assert len(calls) == 3


def test_mis_issues_exige_acceso_concedido_y_pertenencia(db, http_client, mundo, org, monkeypatch):
    _repo(db, org, mundo["p_infra"])
    _repo(db, org, mundo["p_dev"], "https://github.com/acme/privado")
    for repo in db.query(ProjectRepository).filter(
        ProjectRepository.project_id.in_([mundo["p_infra"], mundo["p_dev"]])
    ):
        db.add(RepositoryAccessRequest(
            organization_id=org.id, project_id=repo.project_id, repository_id=repo.id,
            requested_by=mundo["miembro"].id, github_user="dev-a", status="concedido",
        ))
    db.commit()
    llamadas = []

    def leer(owner, repo, *, github_user):
        llamadas.append((owner, repo, github_user))
        return [github_sync.Issue(11, "Requisitos", False, ("dev-a",), "Diseño", "feature/11", in_progress=True)]

    monkeypatch.setattr(github_sync, "leer_issues", leer)
    url = f"{API}/project-tasks/github"
    r = http_client.get(url, headers=_auth(mundo["t_miembro"]))
    assert r.status_code == 200, r.text
    assert [(i["number"], i["branch"], i["status"]) for i in r.json()["issues"]] == [
        (11, "feature/11", "in_progress")
    ]
    assert http_client.get(url, headers=_auth(mundo["t_ajeno"])).json()["issues"] == []
    assert http_client.get(url, headers=_auth(mundo["t_a"])).status_code == 403
    assert llamadas == [("acme", "app", "dev-a")]


@pytest.mark.parametrize("vigente, habilitado", [(False, True), (True, False), (True, True)])
@pytest.mark.parametrize("team", [False, True])
def test_github_exige_acceso_vigente_y_repositorio_habilitado(monkeypatch, vigente, habilitado, team):
    rutas = []
    contenido = base64.b64encode(json.dumps({
        "tareas": {"habilitadas": habilitado, "ramas": {"11": "feature/11"}},
    }).encode()).decode()

    def responder(request):
        path = request.url.path
        rutas.append(path.rsplit("/", 1)[-1])
        if path.endswith("/collaborators/dev-a"):
            return httpx.Response(204 if vigente else 404)
        if path.endswith("/contents/ninjatech.json"):
            return httpx.Response(200, json={"content": contenido, "encoding": "base64"})
        return httpx.Response(200, json=[
            {"number": 11, "title": "Propio", "state": "open", "assignees": [{"login": "Dev-A"}]},
            {"number": 12, "title": "Ajeno", "state": "open", "assignees": [{"login": "dev-b"}]},
        ])

    cliente = httpx.Client(transport=httpx.MockTransport(responder))
    monkeypatch.setattr(github_sync.httpx, "Client", lambda **_: cliente)
    monkeypatch.setattr(github_sync, "_token", lambda *_: "prueba")
    if team and not (vigente and habilitado):
        with pytest.raises(github_sync.NoInstalada):
            github_sync.leer_issues("acme", "app", github_user="dev-a", team=True)
        assert "issues" not in rutas
        return
    issues = github_sync.leer_issues("acme", "app", github_user="dev-a", team=team)
    if vigente and habilitado:
        expected = [(11, "feature/11"), (12, None)] if team else [(11, "feature/11")]
        assert [(issue.numero, issue.rama) for issue in issues] == expected
    else:
        assert not issues
        assert "issues" not in rutas


def test_sincronizar_llena_el_porcentaje_desde_github(db, http_client, mundo, org, monkeypatch):
    pid, h = mundo["p_infra"], mundo["h"]
    _repo(db, org, pid)
    monkeypatch.setattr(github_sync, "leer_repo",
                        lambda o, r: ({"etapas": {"diagnostico": {"hito": "Levantamiento"}}},
                                      [Hito("Levantamiento", 1, 3)]))
    r = sync(http_client, h, pid)
    assert r.status_code == 200, r.text
    assert r.json()["repositories"] == [{"name": "app", "status": "ok", "milestones": 1, "manifest": True}]
    diag = next(f for f in ver(http_client, mundo["t_a"], pid).json()["phases"] if f["key"] == "diagnostico")
    assert (diag["percent"], diag["source"]) == (75, "repo")


@pytest.mark.parametrize("failure", ["sin_app", "error"])
def test_partial_sync_preserves_last_complete_progress(db, http_client, mundo, org, monkeypatch, failure):
    pid, headers = mundo["p_infra"], mundo["h"]
    _repo(db, org, pid)
    _repo(db, org, pid, "https://github.com/acme/docs")
    available = True
    done = 1

    def read_repo(owner, repo):
        if repo == "docs" and not available:
            if failure == "sin_app":
                raise github_sync.NoInstalada
            raise httpx.ReadTimeout("Sin respuesta")
        if repo == "docs":
            return None, [Hito("Diagnóstico", 1, 1), Hito("Planificación", 0, 2)]
        return None, [Hito("Diagnóstico", 2 - done, done)]

    def by_phase(response):
        assert response.status_code == 200
        return {item["key"]: (item["repo_percent"], item["repo_synced_at"])
                for item in response.json()["phases"]}

    monkeypatch.setattr(github_sync, "leer_repo", read_repo)
    initial = by_phase(sync(http_client, headers, pid))
    assert initial["diagnostico"][0] == 50
    assert initial["planificacion"][0] == 100
    done, available = 2, False
    partial = sync(http_client, headers, pid)
    assert {item["status"] for item in partial.json()["repositories"]} == {"ok", failure}
    assert by_phase(partial) == initial
    available = True
    recovered = by_phase(sync(http_client, headers, pid))
    assert recovered["diagnostico"][0] == 75
    assert recovered["planificacion"][0] == 100


def test_lo_puesto_a_mano_gana_a_github(db, http_client, mundo, org, monkeypatch):
    pid, h = mundo["p_infra"], mundo["h"]
    _repo(db, org, pid)
    http_client.put(f"{API}/tracking/projects/{pid}/phases", headers=h,
                    json=[{"key": "diagnostico", "label": "Diagnóstico", "percent": 20}])
    monkeypatch.setattr(github_sync, "leer_repo", lambda o, r: (None, [Hito("Diagnóstico", 0, 4)]))
    assert sync(http_client, h, pid).status_code == 200
    diag = next(f for f in ver(http_client, mundo["t_a"], pid).json()["phases"] if f["key"] == "diagnostico")
    assert (diag["percent"], diag["source"]) == (20, "manual")


def test_un_repo_sin_la_app_instalada_se_informa(db, http_client, mundo, org, monkeypatch):
    pid = mundo["p_infra"]
    _repo(db, org, pid)

    def sin_app(o, r):
        raise github_sync.NoInstalada

    monkeypatch.setattr(github_sync, "leer_repo", sin_app)
    r = sync(http_client, mundo["h"], pid)
    assert r.status_code == 200
    assert r.json()["repositories"][0]["status"] == "sin_app"
    assert db.query(ProjectPhase).count() == 0


def test_sin_la_app_configurada_responde_503(db, http_client, mundo, org, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "github_app_id", "")
    pid = mundo["p_infra"]
    _repo(db, org, pid)
    assert sync(http_client, mundo["h"], pid).status_code == 503


def test_sin_repositorio_de_github_no_hay_nada_que_leer(db, http_client, mundo, org):
    pid = mundo["p_infra"]
    _repo(db, org, pid, url="https://gitlab.com/acme/app")
    assert sync(http_client, mundo["h"], pid).status_code == 422


def test_solo_un_admin_sincroniza(db, http_client, mundo, org):
    pid = mundo["p_infra"]
    _repo(db, org, pid)
    assert sync(http_client, _auth(mundo["t_miembro"]), pid).status_code == 403
    assert sync(http_client, _auth(mundo["t_b"]), pid).status_code == 404


def test_team_tasks_per_project_and_own_grant(db, http_client, mundo, org, monkeypatch):
    pid = mundo["p_infra"]
    url = f"{API}/project-tasks/github/team?project_id={pid}"
    _repo(db, org, pid)
    _repo(db, org, pid, "https://github.com/acme/sin-acceso")
    _repo(db, org, mundo["p_dev"], "https://github.com/acme/otro")
    calls = []

    def read(owner, name, *, github_user, team):
        calls.append((owner, name, github_user, team))
        return [github_sync.Issue(3, "Entrega", False, ("otro", "dev-a"), "M1"),
                github_sync.Issue(4, "Sin asignar", False, (), "M1")]

    monkeypatch.setattr(github_sync, "leer_issues", read)
    for who in ["t_a", "t_miembro"]:
        assert http_client.get(url, headers=_auth(mundo[who])).status_code == 403
    assert http_client.get(url, headers=mundo["h"]).json() == {"issues": [], "unavailable_repositories": 2}
    assert not calls
    repo = db.query(ProjectRepository).filter_by(project_id=pid, url="https://github.com/acme/app").one()
    db.add(RepositoryAccessRequest(organization_id=org.id, project_id=pid, repository_id=repo.id,
                                  requested_by=mundo["admin"].id, github_user="dev-a", status="concedido"))
    db.commit()
    result = http_client.get(url, headers=mundo["h"]).json()
    assert calls == [("acme", "app", "dev-a", True)]
    assert [i["assignees"] for i in result["issues"]] == [["otro", "dev-a"], []]
    assert result["unavailable_repositories"] == 1
    assert http_client.get(url+"99999", headers=mundo["h"]).status_code == 404


def test_leyenda_issue_pages_keep_each_project_task_once(db, http_client, mundo, org, monkeypatch):
    """Una tarea repetida en la página siguiente cuenta una vez por repositorio."""
    pid, headers = mundo["p_dev"], mundo["h"]
    for name in ("leyenda-7", "py-00"):
        url = f"https://github.com/marksato13/{name}"
        _repo(db, org, pid, url)
        repo = db.query(ProjectRepository).filter_by(project_id=pid, url=url).one()
        db.add(RepositoryAccessRequest(organization_id=org.id, project_id=pid, repository_id=repo.id,
                                      requested_by=mundo["admin"].id, github_user="dev-a", status="concedido"))
    db.commit()
    manifest = {"version": 1, "template": "web-estatica", "root": "codigo/", "omitted": [],
                "tareas": {"habilitadas": True}}
    content = base64.b64encode(json.dumps(manifest).encode()).decode()
    task = {"number": 7, "state": "open", "assignees": [{"login": "dev-a"}], "labels": ["En curso"]}
    page_two = [{**task, "title": "Partidas"}, {**task, "number": 8, "title": "Sonido", "assignees": []}]

    def respond(request):
        path = request.url.path
        assert request.method == "GET" and path.startswith("/repos/marksato13/")
        if path.endswith("/collaborators/dev-a"):
            return httpx.Response(204)
        if path.endswith("/contents/ninjatech.json"):
            return httpx.Response(200, json={"encoding": "base64", "content": content})
        if path.endswith("/ninjatech-py-plataforma/issues"):
            return httpx.Response(200, json=[{**task, "title": "Seguimiento"}])
        assert path.endswith("/ninjadev-juego-leyenda-7/issues")
        if request.url.params["page"] == "1":
            return httpx.Response(200, json=[{**task, "title": "Partidas"}, {"pull_request": {}}],
                                  headers={"Link": f'<{github_sync.API}{path}?page=2>; rel="next"'})
        return httpx.Response(200, json=page_two)

    client = httpx.Client
    monkeypatch.setattr(github_sync.httpx, "Client", lambda **kw: client(transport=httpx.MockTransport(respond), **kw))
    monkeypatch.setattr(github_sync, "_token", lambda *_: "prueba")
    personal = f"{API}/project-tasks/github"
    team = f"{personal}/team?project_id={pid}"

    def check(address, expected, unavailable=0):
        response = http_client.get(address, headers=headers)
        assert response.status_code == 200
        data = response.json()
        assert data["unavailable_repositories"] == unavailable
        assert sorted(row["title"] for row in data["issues"]) == expected

    check(personal, ["Partidas", "Seguimiento"])
    check(team, ["Partidas", "Seguimiento", "Sonido"])
    # La segunda página ahora contradice la primera. Evitar publicar datos parciales.
    page_two[0]["state"] = "closed"
    for address in (personal, team):
        check(address, ["Seguimiento"], 1)


@pytest.mark.parametrize("payload", [
    {}, [None], [{"number": True}], [{"title": None}], [{"state": "invalido"}],
    [{"assignees": [None]}], [{"milestone": "Desarrollo"}], [{"sub_issues_summary": {"total": 1, "completed": 2}}],
])
def test_incomplete_issue_page_is_unavailable(monkeypatch, payload):
    base = {"number": 8, "title": "Sonido", "state": "open"}
    if isinstance(payload, list):
        payload = [{**base, **row} if isinstance(row, dict) else row for row in payload]
    client = httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(200, json=payload)))
    monkeypatch.setattr(github_sync.httpx, "Client", lambda **_: client)
    monkeypatch.setattr(github_sync, "_token", lambda *_: "prueba")
    with pytest.raises(ValueError):
        github_sync.leer_issues("marksato13", "leyenda-7")

OLD_URL = "https://github.com/marksato13/ninjasec-platform"
CURRENT_URL = "https://github.com/marksato13/ninjatech-py-plataforma"


def test_renamed_project_reads_milestones_once(db, http_client, mundo, org, monkeypatch):
    pid = mundo["p_dev"]
    _repo(db, org, pid, OLD_URL)
    _repo(db, org, pid, CURRENT_URL)
    calls = []

    def read(owner, repo):
        calls.append((owner, repo))
        return None, [Hito("Desarrollo", 19, 6)]

    monkeypatch.setattr(github_sync, "leer_repo", read)
    result = sync(http_client, mundo["h"], pid)
    assert result.status_code == 200, result.text
    assert calls == [("marksato13", "ninjatech-py-plataforma")]
    assert result.json()["github_phases"]["implementacion"] == {"closed": 6, "total": 25, "percent": 24}


def test_renamed_repository_keeps_grant_and_links(db, http_client, mundo, org, monkeypatch):
    pid, headers = mundo["p_infra"], mundo["h"]
    _repo(db, org, pid, OLD_URL)
    repo_id = db.query(ProjectRepository).filter_by(project_id=pid, url=OLD_URL).one().id
    db.add(RepositoryAccessRequest(organization_id=org.id, project_id=pid, repository_id=repo_id,
                                   requested_by=mundo["admin"].id, github_user="dev-a", status="concedido"))
    db.commit()
    path = f"{API}/projects/{pid}/repositories"
    listed = http_client.get(path, headers=headers).json()
    assert [(r["id"], r["url"]) for r in listed] == [(repo_id, CURRENT_URL)]
    assert db.get(ProjectRepository, repo_id).url == OLD_URL
    payload = {"name": "Plataforma", "url": CURRENT_URL}
    assert http_client.post(path, headers=headers, json=payload).status_code == 409

    def read(owner, repo, *, github_user, team=False):
        assert (owner, repo, github_user) == ("marksato13", "ninjatech-py-plataforma", "dev-a")
        return [github_sync.Issue(44, "Entrega", False, ("dev-a",), "M1", "feature/44", padre_numero=9)]

    monkeypatch.setattr(github_sync, "leer_issues", read)
    for suffix in ("", f"/team?project_id={pid}"):
        response = http_client.get(f"{API}/project-tasks/github{suffix}", headers=headers)
        assert response.status_code == 200
        [issue] = response.json()["issues"]
        assert (issue["repository_id"], issue["url"]) == (repo_id, f"{CURRENT_URL}/issues/44")
        assert (issue["milestone"], issue["branch"], issue["parent_number"]) == ("M1", "feature/44", 9)
    saved = http_client.put(f"{path}/{repo_id}", headers=headers, json={**payload, "url": OLD_URL + ".git"})
    assert saved.status_code == 200
    db.expire_all()
    assert db.get(ProjectRepository, repo_id).url == CURRENT_URL


def test_duplicate_urls_never_reuse_a_revoked_grant(db, http_client, mundo, org, monkeypatch):
    pid, headers = mundo["p_infra"], mundo["h"]
    for url in (OLD_URL, CURRENT_URL):
        _repo(db, org, pid, url)
    ids = [r.id for r in db.query(ProjectRepository).filter_by(project_id=pid).all()]

    def requests(state):
        for repo_id in ids:
            db.add(RepositoryAccessRequest(organization_id=org.id, project_id=pid, repository_id=repo_id,
                                           requested_by=mundo["admin"].id, github_user="dev-a", status=state))
        db.commit()

    calls = []

    def read(owner, repo, *, github_user, team=False):
        calls.append((owner, repo, team))
        return [github_sync.Issue(44, "Entrega", False, ("dev-a",), "M1")]

    monkeypatch.setattr(github_sync, "leer_issues", read)
    for state, expected in (("concedido", 1), ("rechazado", 0)):
        requests(state)
        for suffix in ("", f"/team?project_id={pid}"):
            result = http_client.get(f"{API}/project-tasks/github{suffix}", headers=headers)
            assert result.status_code == 200
            assert len(result.json()["issues"]) == expected
    assert calls == [("marksato13", "ninjatech-py-plataforma", False), ("marksato13", "ninjatech-py-plataforma", True)]
