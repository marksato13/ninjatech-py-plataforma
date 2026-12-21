"""Comprueba las lecturas del router de documentos con identidades de ensayo."""


def probar_descargas() -> dict[str, int]:
    """Solo para el backend desechable con el esquema completo ya restaurado.

    La aplicación en memoria recibe identidades sintéticas, por lo que esta
    prueba cubre la autorización del router y deja fuera el inicio de sesión
    y los filtros de módulos y líneas que se aplican durante la autenticación.
    """
    from pathlib import Path

    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from sqlalchemy import text
    from sqlalchemy.orm import Session

    from app.common.storage import storage
    from app.db.session import engine

    url = engine.url
    root = Path("/data/uploads")
    if (
        url.get_backend_name() != "postgresql"
        or url.host != "postgres"
        or url.database != "ensayo"
        or {"host", "hostaddr", "service", "dbname"}.intersection(url.query)
        or storage.root != root
        or root.resolve() != root
        or not root.is_dir()
    ):
        raise RuntimeError("La base o el almacenamiento no corresponden al ensayo aislado")

    # Documento, organización, proyecto, título, clave vigente e historial esperado.
    cases = {
        1001: (11, 101, "Acta QA A", "organizations/11/documents/329ccd95d9f74fd9ada3ad20c10020ac.txt", [5012, 5011]),
        2002: (22, 202, "Acta QA B", "organizations/22/documents/980ca597e2784e90abcbc37b6a150ad6.txt", [5022, 5021]),
    }
    with engine.connect() as connection:
        connection.execute(text("SET TRANSACTION READ ONLY"))
        if connection.scalar(text("SELECT current_database()")) != "ensayo":
            raise RuntimeError("La conexión activa no corresponde al ensayo")
        rows = connection.execute(text("""
            SELECT d.id, p.organization_id, d.project_id, d.title, d.file_key, d.version
            FROM project_docs d LEFT JOIN projects p ON p.id = d.project_id
            ORDER BY d.id LIMIT 3
        """)).all()
    if rows != [(doc, org, project, title, key, 3) for doc, (org, project, title, key, _) in cases.items()]:
        raise RuntimeError("Los documentos de la base no coinciden con la muestra QA")
    for _, _, _, key, _ in cases.values():
        path = root / key
        if path.resolve() != path or not path.is_file():
            raise RuntimeError("El archivo de la muestra no es regular o sale de uploads")

    from app.common.deps.auth import CurrentUser, get_current_user
    from app.common.deps.database import get_db
    from app.modules.docs.routers.router import router

    def read_only_db():
        with Session(engine) as db:
            db.execute(text("SET TRANSACTION READ ONLY"))
            yield db

    # Instancia privada sin arranque del backend, datos iniciales ni puerto HTTP.
    qa = FastAPI()
    qa.include_router(router, prefix="/api/v1")
    qa.dependency_overrides[get_db] = read_only_db
    roles = ("admin", "super_admin")
    result = {
        "organizaciones": len(cases), "roles": len(roles), "descargas": 0,
        "descargas_ajenas_404": 0, "historiales_ajenos_404": 0,
    }
    base = "/api/v1/project-docs"
    with TestClient(qa, follow_redirects=False, raise_server_exceptions=False) as client:
        def get(suffix="", expected=200):
            response = client.get(base + suffix)
            if response.status_code != expected:
                raise RuntimeError(f"GET {base}{suffix} devolvió {response.status_code}, se esperaba {expected}")
            return response

        for doc, other in ((1001, 2002), (2002, 1001)):
            org, project, title, _, versions = cases[doc]
            other_project = cases[other][1]
            for role in roles:
                actor = CurrentUser(
                    id=9000 + org, organization_id=org, role=role,
                    email=f"qa{org}@example.invalid", full_name="Ensayo QA",
                )
                qa.dependency_overrides[get_current_user] = lambda: actor
                items = get().json()
                if len(items) != 1 or get(f"?project_id={other_project}").json() != []:
                    raise RuntimeError("El listado no aísla los proyectos de las dos organizaciones")
                item = items[0]
                download = f"/{doc}/download"
                if (
                    (item["id"], item["project_id"], item["title"], item["version"]) != (doc, project, title, 3)
                    or item["file_url"] != base + download or "file_key" in item
                ):
                    raise RuntimeError("El documento publicado no corresponde al proyecto de prueba")
                if get(download).content != f"Acta QA {org} v3\n".encode("ascii"):
                    raise RuntimeError("La descarga no corresponde a la versión vigente de la organización")
                result["descargas"] += 1
                get(f"/{other}/download", 404)
                result["descargas_ajenas_404"] += 1
                history = get(f"/{doc}/versions").json()
                if (
                    [row["id"] for row in history] != versions
                    or [row["version"] for row in history] != [2, 1]
                    or any("file_key" in row for row in history)
                ):
                    raise RuntimeError("El historial devuelto no corresponde al documento de prueba")
                get(f"/{other}/versions", 404)
                result["historiales_ajenos_404"] += 1
    return result
