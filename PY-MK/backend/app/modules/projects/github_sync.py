"""Lee de GitHub el avance de cada etapa con la GitHub App de NinjaTech (solo lectura).

Cómo se mide una etapa: por sus **hitos** (milestones) de GitHub, issues cerrados entre
issues totales. Qué hito es de qué etapa:

1. si el repositorio tiene `ninjatech.json` con `"etapas": {"diagnostico": {"hito": "Descubrimiento"}}`,
   manda eso;
2. si no, el hito cuyo título coincide con la clave o con el nombre de la etapa en el proyecto
   (sin mayúsculas ni tildes).

La clave privada de la app vive en un archivo del servidor (`GITHUB_APP_PRIVATE_KEY_PATH`),
nunca en la base ni en el repositorio. Cada lectura pide un token de instalación que caduca
en una hora y solo puede leer.
"""

from __future__ import annotations

import base64
import json
import re
import time
import unicodedata
from dataclasses import dataclass
from pathlib import Path

import httpx
import jwt

from app.core import fases
from app.core.config import settings

API = "https://api.github.com"
_URL = re.compile(r"^https://github\.com/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))/([A-Za-z0-9._-]{1,100}?)(?:\.git)?/?$", re.ASCII | re.IGNORECASE)
_MANIFIESTO_MAX = 256 * 1024

# Renombres de GitHub en la cuenta del equipo, de nombre anterior a vigente.
# Solo repositorios públicos: este archivo también lo es.
_OWNER = "marksato13"
_RENAMED = {
    "ninjasec-platform": "ninjatech-py-plataforma",
    "py-00": "ninjatech-py-plataforma",
    "leyenda-7": "ninjadev-juego-leyenda-7",
    "ninjasec-programacion-produccion": "ninjadev-py-programacion-produccion",
    "ninjasec-prototipo-ts": "ninjatech-py-plataforma-prototipo-ts",
    "jur-automatizacion-bim": "ninjaauto-bim",
    "ninjaauto-py-bim-jur": "ninjaauto-bim",
}
_CURRENT = frozenset(_RENAMED.values())


class SinConfigurar(Exception):
    """El servidor no tiene la GitHub App configurada."""


class NoInstalada(Exception):
    """La app no está instalada en ese repositorio."""


@dataclass(frozen=True)
class Hito:
    titulo: str
    abiertos: int
    cerrados: int


@dataclass(frozen=True)
class Issue:
    numero: int
    titulo: str
    cerrado: bool
    responsables: tuple[str, ...]
    hito: str | None
    rama: str | None = None
    # Cuantas subtareas tiene y cuantas estan hechas. Viene gratis en el
    # listado (`sub_issues_summary`), sin una sola llamada de mas.
    subtareas_hechas: int = 0
    subtareas_total: int = 0
    # A que tarea pertenece, si pertenece a alguna. GitHub NO lo devuelve en
    # ningun endpoint de issue: hay que preguntarlo por cada padre.
    padre_numero: int | None = None
    padre_titulo: str | None = None
    in_progress: bool = False

    @property
    def status(self) -> str:
        if self.cerrado:
            return "done"
        return "in_progress" if self.in_progress else "pending"


def _has_label(labels: object, expected: str) -> bool:
    """GitHub puede incluir nombres o etiquetas expandidas. La coincidencia es completa."""
    if not expected or not isinstance(labels, list):
        return False
    for label in labels:
        name = label.get("name") if isinstance(label, dict) else label
        if isinstance(name, str) and name.strip().casefold() == expected:
            return True
    return False


def repo_de(url: str) -> tuple[str, str] | None:
    m = _URL.match((url or "").strip())
    if not m or m[2] in (".", ".."):
        return None
    # Resolver antes de pedir la instalación, sin seguir redirecciones ni
    # cambiar repositorios homónimos de otras cuentas.
    if m[1].lower() == _OWNER:
        name = _RENAMED.get(m[2].lower(), m[2].lower())
        if name in _CURRENT:
            return _OWNER, name
    return m[1], m[2]


def canonical_url(url: str) -> str:
    """Dirección pública actual. Los enlaces de otros proveedores no cambian."""
    repo = repo_de(url)
    return f"https://github.com/{repo[0]}/{repo[1]}" if repo else url


def _cabeceras(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "ninjatech-sync"}


def _jwt_de_la_app() -> str:
    if not settings.github_app_id or not settings.github_app_private_key_path:
        raise SinConfigurar
    try:
        clave = Path(settings.github_app_private_key_path).read_text(encoding="utf-8")
    except OSError as e:
        raise SinConfigurar from e
    ahora = int(time.time())
    return jwt.encode({"iat": ahora - 60, "exp": ahora + 540, "iss": str(settings.github_app_id)}, clave,
                      algorithm="RS256")


def _token(c: httpx.Client, owner: str, repo: str) -> str:
    h = _cabeceras(_jwt_de_la_app())
    r = c.get(f"{API}/repos/{owner}/{repo}/installation", headers=h)
    if r.status_code == 404:
        raise NoInstalada
    r.raise_for_status()
    r = c.post(f"{API}/app/installations/{r.json()['id']}/access_tokens", headers=h,
               json={"repositories": [repo], "permissions": {"contents": "read", "issues": "read", "metadata": "read"}})
    r.raise_for_status()
    return r.json()["token"]


def leer_repo(owner: str, repo: str) -> tuple[dict | None, list[Hito]]:
    """Lee los hitos completos o señala un error. Un 404 del manifiesto permite omitirlo."""
    with httpx.Client(timeout=15) as c:
        h = _cabeceras(_token(c, owner, repo))
        manifiesto = None
        r = c.get(f"{API}/repos/{owner}/{repo}/contents/ninjatech.json", headers=h)
        if r.status_code != 404:
            # Solo la ausencia del archivo permite buscar los hitos por nombre.
            r.raise_for_status()
            datos = r.json()
            if (not isinstance(datos, dict) or datos.get("encoding") != "base64"
                    or not isinstance(datos.get("content"), str)
                    or not isinstance(datos.get("size", 0), int) or datos.get("size", 0) > _MANIFIESTO_MAX):
                raise ValueError("No se puede leer el manifiesto de etapas")
            manifiesto = json.loads(base64.b64decode(datos["content"]))
            if not isinstance(manifiesto, dict):
                raise ValueError("Formato de manifiesto no válido")
        hitos: list[Hito] = []
        for pagina in (1, 2, 3):
            r = c.get(f"{API}/repos/{owner}/{repo}/milestones", headers=h,
                      params={"state": "all", "per_page": 100, "page": pagina})
            r.raise_for_status()
            lote = r.json()
            if not isinstance(lote, list):
                raise ValueError("Listado de hitos no válido")
            for item in lote:
                if not isinstance(item, dict) or not isinstance(item.get("title"), str) or not item["title"].strip():
                    raise ValueError("Hito incompleto")
                opened, closed = item.get("open_issues"), item.get("closed_issues")
                # Un booleano es un subtipo de int en Python. No debe borrar un avance válido.
                if any(type(value) is not int or value < 0 for value in (opened, closed)):
                    raise ValueError("Hito con recuentos de issues no válidos")
                hitos.append(Hito(item["title"], opened, closed))
            if "next" not in r.links:
                return manifiesto, hitos
        # Mantener el límite de tres llamadas sin tomar una muestra por el total.
        raise ValueError("La lista de hitos supera el límite de lectura")


# Cuantos padres se consultan como maximo para armar la jerarquia. Cada uno
# cuesta una llamada; sin tope, un repositorio con cientos de tareas padre
# convertiria una lectura en una tormenta de peticiones.
_MAX_PADRES = 60


def _padres(c: httpx.Client, h: dict[str, str], owner: str, repo: str,
            crudos: list[dict]) -> dict[int, int]:
    """Devuelve {numero de hijo: numero de padre}.

    Un padre puede incluir hijos de otros repositorios. Solo se vinculan
    los issues presentes en el listado local, comparando el id de GitHub.
    Los números por sí solos se repiten entre repositorios.
    """
    locales = {x["id"]: x["number"] for x in crudos if type(x.get("id")) is int and x["id"] > 0}
    padres = [x["number"] for x in crudos if (x.get("sub_issues_summary") or {}).get("total")]
    de_quien: dict[int, int] = {}
    for numero in padres[:_MAX_PADRES]:
        r = c.get(f"{API}/repos/{owner}/{repo}/issues/{numero}/sub_issues",
                  headers=h, params={"per_page": 100})
        # Un padre que falla no puede tumbar la lectura entera: se pierde su
        # jerarquia y sus hijos se muestran sueltos, que es como estaban antes.
        if r.status_code != 200:
            continue
        try:
            children = r.json()
        except ValueError:
            continue
        if not isinstance(children, list):
            continue
        for child in children:
            child_id = child.get("id") if isinstance(child, dict) else None
            if type(child_id) is not int or child_id <= 0:
                continue
            local = locales.get(child_id)
            if local is not None:
                de_quien[local] = numero
    return de_quien


def _validate_issue(item: dict) -> None:
    """Rechaza filas incompletas antes de vincular padres o repartir tareas."""
    number = item.get("number")
    title = item.get("title")
    if (type(number) is not int or number <= 0 or not isinstance(title, str) or not title.strip()
            or item.get("state") not in ("open", "closed")):
        raise ValueError("Issue incompleto")
    users = item.get("assignees", [])
    if not isinstance(users, list) or any(
        not isinstance(user, dict) or not isinstance(user.get("login"), str) or not user["login"].strip()
        for user in users
    ):
        raise ValueError("Responsables de issue no válidos")
    milestone = item.get("milestone")
    if milestone is not None and (not isinstance(milestone, dict)
                                  or not isinstance(milestone.get("title"), str) or not milestone["title"].strip()):
        raise ValueError("Hito de issue no válido")
    summary = item.get("sub_issues_summary")
    if summary is not None:
        if not isinstance(summary, dict):
            raise ValueError("Resumen de subtareas no válido")
        done, total = summary.get("completed", 0), summary.get("total", 0)
        if type(done) is not int or type(total) is not int or not 0 <= done <= total:
            raise ValueError("Recuentos de subtareas no válidos")


def leer_issues(owner: str, repo: str, *, github_user: str | None = None, team: bool = False) -> list[Issue]:
    """Lee issues abiertos y cerrados con el mismo acceso de solo lectura de la app."""
    def denied():
        if team:
            raise NoInstalada("No se puede leer el equipo del repositorio.")
        return []

    if team and not github_user:
        return denied()
    with httpx.Client(timeout=15) as c:
        h = _cabeceras(_token(c, owner, repo))
        ramas = {}
        progress_label = "en curso"
        if github_user is not None:
            if not re.fullmatch(r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})", github_user):
                return denied()
            acceso = c.get(f"{API}/repos/{owner}/{repo}/collaborators/{github_user}", headers=h)
            if acceso.status_code == 404:
                return denied()
            acceso.raise_for_status()
            if acceso.status_code != 204:
                return denied()
            archivo = c.get(f"{API}/repos/{owner}/{repo}/contents/ninjatech.json", headers=h)
            if archivo.status_code == 404:
                return denied()
            archivo.raise_for_status()
            datos = archivo.json()
            if not isinstance(datos, dict) or datos.get("encoding") != "base64" or datos.get("size", 0) > _MANIFIESTO_MAX:
                return denied()
            manifiesto = json.loads(base64.b64decode(datos["content"]))
            config = manifiesto.get("tareas") if isinstance(manifiesto, dict) else None
            if not isinstance(config, dict) or config.get("habilitadas") is not True:
                return denied()
            label = config.get("etiqueta_en_curso", "En curso")
            progress_label = label.strip().casefold() if isinstance(label, str) else ""
            declaradas = config.get("ramas")
            if isinstance(declaradas, dict):
                ramas = declaradas
        # Se recogen TODOS antes de filtrar por persona. Si se filtrara aqui,
        # una subtarea mia cuyo padre es de otra persona quedaria huerfana: se
        # veria la hoja sin saber de que arbol cuelga.
        by_number: dict[int, dict] = {}
        completo = False
        for pagina in range(1, 11):
            r = c.get(f"{API}/repos/{owner}/{repo}/issues", headers=h,
                      params={"state": "all", "per_page": 100, "page": pagina})
            r.raise_for_status()
            page = r.json()
            if not isinstance(page, list):
                raise ValueError("Página de issues incompleta")
            for item in page:
                if not isinstance(item, dict):
                    raise ValueError("Issue no válido")
                if "pull_request" in item:
                    continue
                _validate_issue(item)
                # El orden de GitHub puede cambiar entre dos páginas. El número
                # identifica una tarea solo dentro de este repositorio.
                previous = by_number.setdefault(item["number"], item)
                if previous != item:
                    raise ValueError("Versiones incompatibles del mismo issue")
            if "next" not in r.links:
                completo = True
                break
        if not completo:
            # No devuelvas un inventario truncado como si fuera completo.
            raise ValueError("La lectura de issues excede el límite de diez páginas")

        crudos = list(by_number.values())
        titulos = {x["number"]: x["title"] for x in crudos}
        de_quien = _padres(c, h, owner, repo, crudos)

        issues: list[Issue] = []
        for item in crudos:
            responsables = tuple(x["login"] for x in item.get("assignees", []))
            if not team and github_user is not None and github_user.lower() not in {x.lower() for x in responsables}:
                continue
            hito = item.get("milestone")
            rama = ramas.get(str(item["number"]))
            resumen = item.get("sub_issues_summary") or {}
            padre = de_quien.get(item["number"])
            issues.append(Issue(
                numero=item["number"], titulo=item["title"], cerrado=item["state"] == "closed",
                responsables=responsables,
                hito=hito["title"] if hito else None,
                rama=rama[:200] if isinstance(rama, str) and rama.strip() else None,
                subtareas_hechas=int(resumen.get("completed") or 0),
                subtareas_total=int(resumen.get("total") or 0),
                padre_numero=padre,
                padre_titulo=titulos.get(padre) if padre else None,
                in_progress=item["state"] == "open" and _has_label(item.get("labels"), progress_label),
            ))
        return issues


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    return " ".join("".join(ch for ch in s if not unicodedata.combining(ch)).lower().split())


def conteos(manifiesto: dict | None, hitos: list[Hito], rotulos: dict[str, str]) -> dict[str, tuple[int, int]]:
    """Por etapa: (issues cerrados, issues totales) de sus hitos. Solo etapas con algún issue."""
    etapas = manifiesto.get("etapas") if isinstance(manifiesto, dict) else None
    salida: dict[str, tuple[int, int]] = {}
    for clave in fases.CLAVES:
        decl = etapas.get(clave) if isinstance(etapas, dict) else None
        if isinstance(decl, dict) and isinstance(decl.get("hito"), str) and decl["hito"].strip():
            nombres = {_norm(decl["hito"])}
        else:
            nombres = {_norm(clave), _norm(rotulos.get(clave, ""))} - {""}
        elegidos = [h for h in hitos if _norm(h.titulo) in nombres]
        total = sum(h.abiertos + h.cerrados for h in elegidos)
        if total:
            salida[clave] = (sum(h.cerrados for h in elegidos), total)
    return salida
