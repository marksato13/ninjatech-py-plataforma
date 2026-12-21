"""Muestra sintética de documentos para el ensayo aislado de 33-P-06 y 33-P-08.

Solo reproduce las columnas necesarias para verificar el vínculo con uploads.
La carga opcional con el ORM requiere un backend de ensayo ya migrado y vacío.
"""

_A2 = "organizations/11/documents/e6e4cb5909f84da9a1453fe7b3b98cca.txt"
_A3 = "organizations/11/documents/329ccd95d9f74fd9ada3ad20c10020ac.txt"
_B2 = "organizations/22/documents/6e964d6d48ed48b2b61753d70c46cf02.txt"
_B3 = "organizations/22/documents/980ca597e2784e90abcbc37b6a150ad6.txt"

# Mismo nombre y tamaño en los cuatro casos. Solo los bytes distinguen las actas.
_EXPECTED_FILES = {
    _A2: b"Acta QA 11 v2\n",
    _A3: b"Acta QA 11 v3\n",
    _B2: b"Acta QA 22 v2\n",
    _B3: b"Acta QA 22 v3\n",
}
ARCHIVOS: dict[str, bytes] = _EXPECTED_FILES.copy()

SQL_PREPARAR = f"""
CREATE TABLE organizations (
    id INTEGER PRIMARY KEY, name VARCHAR(150) NOT NULL, slug VARCHAR(150) UNIQUE NOT NULL
);
CREATE TABLE projects (
    id INTEGER PRIMARY KEY, organization_id INTEGER NOT NULL REFERENCES organizations(id),
    name VARCHAR(160) NOT NULL
);
CREATE TABLE doc_types (
    id INTEGER PRIMARY KEY, name VARCHAR(120) UNIQUE NOT NULL
);
CREATE TABLE project_docs (
    id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id),
    doc_type_id INTEGER NOT NULL REFERENCES doc_types(id), title VARCHAR(160) NOT NULL,
    version INTEGER NOT NULL, file_url VARCHAR(500), file_name VARCHAR(255),
    file_type VARCHAR(120), file_size INTEGER, file_key VARCHAR(500)
);
CREATE TABLE project_doc_versions (
    id INTEGER PRIMARY KEY, organization_id INTEGER NOT NULL REFERENCES organizations(id),
    document_id INTEGER NOT NULL REFERENCES project_docs(id) ON DELETE CASCADE,
    title VARCHAR(160) NOT NULL, version INTEGER NOT NULL, file_url VARCHAR(500),
    file_name VARCHAR(255), file_type VARCHAR(120), file_size INTEGER, file_key VARCHAR(500),
    UNIQUE (organization_id, document_id, version)
);

INSERT INTO organizations VALUES (11, 'QA A', 'qa-a'), (22, 'QA B', 'qa-b');
INSERT INTO projects VALUES (101, 11, 'Proyecto QA A'), (202, 22, 'Proyecto QA B');
INSERT INTO doc_types VALUES (31, 'Inicio QA'), (32, 'Cierre QA');
INSERT INTO project_docs VALUES
    (1001, 101, 31, 'Acta QA A', 3, '/api/v1/project-docs/1001/download',
     'acta.txt', 'text/plain', 14, '{_A3}'),
    (2002, 202, 32, 'Acta QA B', 3, '/api/v1/project-docs/2002/download',
     'acta.txt', 'text/plain', 14, '{_B3}');

-- La primera carga archiva la v1 sin archivo. La segunda conserva el adjunto de la v2.
INSERT INTO project_doc_versions (id, organization_id, document_id, title, version) VALUES
    (5011, 11, 1001, 'Acta QA A', 1), (5021, 22, 2002, 'Acta QA B', 1);
INSERT INTO project_doc_versions VALUES
    (5012, 11, 1001, 'Acta QA A', 2, '/api/v1/project-docs/1001/download',
     'acta.txt', 'text/plain', 14, '{_A2}'),
    (5022, 22, 2002, 'Acta QA B', 2, '/api/v1/project-docs/2002/download',
     'acta.txt', 'text/plain', 14, '{_B2}');
"""

# Los LEFT JOIN conservan las referencias rotas para que la validación las detecte.
SQL_INVENTARIO = """
WITH files AS (
    SELECT id AS document_id, NULL AS history_id, NULL AS history_org, version,
           file_url, file_name, file_type, file_size, file_key
    FROM project_docs WHERE file_key IS NOT NULL
    UNION ALL
    SELECT document_id, id, organization_id, version,
           file_url, file_name, file_type, file_size, file_key
    FROM project_doc_versions WHERE file_key IS NOT NULL
)
SELECT CAST(json_build_object(
    'organization_id', o.id, 'project_id', p.id, 'doc_type_id', t.id,
    'document_id', d.id, 'history_id', f.history_id, 'version', f.version,
    'file_key', f.file_key, 'file_name', f.file_name, 'file_type', f.file_type,
    'file_size', f.file_size, 'file_url', f.file_url
) AS TEXT)
FROM files f
LEFT JOIN project_docs d ON d.id = f.document_id
LEFT JOIN doc_types t ON t.id = d.doc_type_id
LEFT JOIN projects p ON p.id = d.project_id
LEFT JOIN organizations o ON o.id = p.organization_id
    AND (f.history_id IS NULL OR f.history_org = o.id)
ORDER BY o.id, d.id, f.version, f.history_id;
"""

_EXPECTED_ROWS = [
    {
        "organization_id": org, "project_id": project, "doc_type_id": kind,
        "document_id": doc, "history_id": history, "version": version,
        "file_key": key, "file_name": "acta.txt", "file_type": "text/plain",
        "file_size": len(_EXPECTED_FILES[key]), "file_url": f"/api/v1/project-docs/{doc}/download",
    }
    for org, project, kind, doc, history, version, key in (
        (11, 101, 31, 1001, 5012, 2, _A2),
        (11, 101, 31, 1001, None, 3, _A3),
        (22, 202, 32, 2002, 5022, 2, _B2),
        (22, 202, 32, 2002, None, 3, _B3),
    )
]


def preparar_orm() -> None:
    """Carga las mismas filas con los modelos del backend en una única transacción."""
    import sqlite3
    from contextlib import closing

    from sqlalchemy import select
    from sqlalchemy.orm import Session

    from app.db.models import DocType, Organization, Project, ProjectDoc
    from app.db.models.project_doc import ProjectDocVersion
    from app.db.session import engine

    url = engine.url
    if (url.get_backend_name() != "postgresql" or url.host != "postgres"
            or url.database != "ensayo" or url.username != "ensayo" or url.query):
        raise RuntimeError("Carga permitida solo en la base efímera del laboratorio")

    models = (Organization, Project, DocType, ProjectDoc, ProjectDocVersion)
    with closing(sqlite3.connect(":memory:")) as source, Session(engine) as db, db.begin():
        # El DDL mínimo nunca se aplica al esquema migrado.
        source.row_factory = sqlite3.Row
        source.executescript(SQL_PREPARAR)
        if any(db.scalar(select(model.id).limit(1)) is not None for model in models):
            raise ValueError("El ensayo requiere las cinco tablas de la muestra vacías")
        for model in models:
            rows = source.execute(f"SELECT * FROM {model.__tablename__}")
            db.add_all(model(**dict(row)) for row in rows)
            db.flush()


def validar(inventario: list[dict], archivos: dict[str, bytes]) -> None:
    """Exige el inventario ordenado y los bytes exactos de la muestra original."""
    if not isinstance(inventario, list) or len(inventario) != len(_EXPECTED_ROWS):
        raise ValueError("Cantidad de adjuntos en la base distinta de la muestra")
    for index, (row, expected) in enumerate(zip(inventario, _EXPECTED_ROWS), start=1):
        if not isinstance(row, dict) or row.keys() != expected.keys():
            raise ValueError(f"Campos de inventario incorrectos en la fila {index}")
        for field, value in expected.items():
            if type(row[field]) is not type(value) or row[field] != value:
                raise ValueError(f"Inventario distinto en la fila {index}, campo {field}")
    if not isinstance(archivos, dict) or archivos.keys() != _EXPECTED_FILES.keys():
        raise ValueError("Faltan archivos o hay rutas inesperadas en uploads")
    for key, content in _EXPECTED_FILES.items():
        if not isinstance(archivos[key], bytes) or archivos[key] != content:
            raise ValueError("Contenido del adjunto distinto de la muestra")
