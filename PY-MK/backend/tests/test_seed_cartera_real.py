"""La cartera real: crea lo que falta, no duplica, no inventa contactos y se retira."""

from __future__ import annotations

from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.db.models.area import Area
from app.db.models.audit_log import AuditLog
from app.db.models.enums import LeadStatus, ProjectStatus
from app.db.models.lead import Lead
from app.db.models.organization import Organization
from app.db.models.project import Project
from app.db.models.project_idea import ProjectIdea
from app.db.models.project_repository import ProjectRepository
from app.db.models.project_type import ProjectType
from app.db.models.service import Service
from app.db.seed_cartera_real import (
    DOJO,
    LEYENDA,
    IDEAS,
    PROSPECTOS,
    STEAM,
    SinOrganizacion,
    borrar_cartera,
    sembrar_cartera,
)


def _n(db, modelo, *donde) -> int:
    return db.scalar(select(func.count()).select_from(modelo).where(*donde))


@pytest.fixture
def org(db, request):
    """Una organización por prueba, y se lleva lo suyo al terminar.

    El slug es único porque la base del conftest se comparte entre pruebas y
    estas confirman: con un slug fijo, la segunda prueba choca contra la
    organización que dejó la primera.
    """
    o = Organization(name=f"Cartera {request.node.name}", slug=f"cartera-{uuid4().hex[:12]}")
    db.add(o)
    db.commit()
    yield o
    db.rollback()
    # En orden: lo que apunta al proyecto antes que el proyecto.
    for modelo in (AuditLog, Lead, ProjectRepository, ProjectIdea, Project, Service, ProjectType, Area):
        db.query(modelo).filter(modelo.organization_id == o.id).delete(synchronize_session=False)
    db.delete(o)
    db.commit()


@pytest.fixture
def catalogo(db, org):
    """Área, tipo y servicio: lo que la conversión a proyecto necesita encontrar."""
    area = Area(organization_id=org.id, name="Área cartera", slug="area-cartera")
    tipo = ProjectType(organization_id=org.id, name="Tipo cartera", slug="tipo-cartera", is_active=True)
    db.add_all([area, tipo])
    db.flush()
    # `Service` llama `title` a lo que `Area` y `ProjectType` llaman `name`.
    servicio = Service(organization_id=org.id, title="Servicio cartera", slug="servicio-cartera",
                       area_id=area.id, project_type_id=tipo.id)
    db.add(servicio)
    db.commit()
    return servicio


def test_sin_organizacion_no_siembra(db):
    """Antes que escribir en la organización equivocada, no escribe."""
    from app.db.seed_cartera_real import ORG_SLUG

    if db.scalar(select(Organization.id).where(Organization.slug == ORG_SLUG)) is not None:
        pytest.skip(f"Esta base ya trae '{ORG_SLUG}': no hay ausencia que comprobar")
    with pytest.raises(SinOrganizacion):
        sembrar_cartera(db, organization_id=None)


def test_crea_la_idea_y_el_prospecto(db, org):
    hechas = sembrar_cartera(db, org.id)
    db.commit()

    assert hechas["ideas"] == len(IDEAS)
    assert hechas["prospectos"] == len(PROSPECTOS)
    assert _n(db, ProjectIdea, ProjectIdea.organization_id == org.id) == len(IDEAS)
    assert _n(db, Lead, Lead.organization_id == org.id) == len(PROSPECTOS)


def test_repetirla_no_duplica(db, org):
    sembrar_cartera(db, org.id)
    db.commit()
    otra = sembrar_cartera(db, org.id)
    db.commit()

    assert otra == {"ideas": 0, "proyectos": 0, "prospectos": 0}
    assert _n(db, ProjectIdea, ProjectIdea.organization_id == org.id) == len(IDEAS)
    assert _n(db, Lead, Lead.organization_id == org.id) == len(PROSPECTOS)


def test_no_pisa_lo_editado_a_mano(db, org):
    """Quien lo tocó desde el panel manda: la semilla no devuelve el texto original."""
    sembrar_cartera(db, org.id)
    db.commit()
    idea = db.scalar(select(ProjectIdea).where(ProjectIdea.title == DOJO))
    idea.problem = "Reescrito por una persona"
    idea.status = "evaluating"
    db.commit()

    sembrar_cartera(db, org.id)
    db.commit()
    db.refresh(idea)
    assert idea.problem == "Reescrito por una persona"
    assert idea.status == "evaluating"


def test_el_prospecto_no_lleva_contacto_inventado(db, org):
    """Un correo falso en el CRM acaba recibiendo un envío: el dominio reservado no."""
    sembrar_cartera(db, org.id)
    db.commit()
    lead = db.scalar(select(Lead).where(Lead.organization_id == org.id))

    assert lead.email.endswith(".invalid")
    assert lead.phone is None
    assert lead.status == LeadStatus.NEW
    # El RUC es el dato con el que se vuelve a la fuente pública.
    assert "20557188810" in lead.source


def test_sin_catalogo_deja_la_idea_sin_convertir(db, org):
    """Falta área o tipo: se prefiere no convertir a inventarse cuál."""
    hechas = sembrar_cartera(db, org.id)
    db.commit()

    assert hechas["proyectos"] == 0
    idea = db.scalar(select(ProjectIdea).where(ProjectIdea.title == DOJO))
    assert idea.project_id is None
    assert _n(db, Project, Project.organization_id == org.id) == 0


def _convertibles() -> int:
    """Las que nacen ya emprendidas. Se cuenta en vez de fijar el número:
    añadir una idea más no debería romper estas pruebas."""
    return sum(1 for datos in IDEAS if datos.get("proyecto"))


def test_con_catalogo_la_idea_ya_es_proyecto(db, org, catalogo):
    hechas = sembrar_cartera(db, org.id)
    db.commit()

    assert hechas["proyectos"] == _convertibles()
    idea = db.scalar(select(ProjectIdea).where(ProjectIdea.title == DOJO))
    proyecto = db.get(Project, idea.project_id)
    assert proyecto is not None
    assert proyecto.name == DOJO
    assert proyecto.status == ProjectStatus.PLANNING
    assert proyecto.organization_id == org.id
    assert idea.service_id == catalogo.id


def test_convierte_una_idea_creada_antes_del_catalogo(db, org):
    """Primera pasada sin catálogo, segunda con él: la conversión llega entonces."""
    sembrar_cartera(db, org.id)
    db.commit()
    area = Area(organization_id=org.id, name="Área tardía", slug="area-tardia")
    tipo = ProjectType(organization_id=org.id, name="Tipo tardío", slug="tipo-tardio", is_active=True)
    db.add_all([area, tipo])
    db.commit()

    segunda = sembrar_cartera(db, org.id)
    db.commit()
    assert segunda["ideas"] == 0
    assert segunda["proyectos"] == _convertibles()
    assert db.scalar(select(ProjectIdea.project_id).where(ProjectIdea.title == DOJO)) is not None


def test_queda_en_la_bitacora(db, org):
    sembrar_cartera(db, org.id)
    db.commit()

    acciones = set(db.scalars(select(AuditLog.action).where(AuditLog.organization_id == org.id)).all())
    assert "project_idea.created" in acciones
    assert "lead.created" in acciones


def test_borrar_lo_retira(db, org):
    sembrar_cartera(db, org.id)
    db.commit()
    quitadas = borrar_cartera(db, org.id)
    db.commit()

    assert quitadas["ideas"] == len(IDEAS)
    assert quitadas["prospectos"] == len(PROSPECTOS)
    assert _n(db, ProjectIdea, ProjectIdea.organization_id == org.id) == 0
    assert _n(db, Lead, Lead.organization_id == org.id) == 0


def test_borrar_respeta_la_idea_ya_emprendida(db, org, catalogo):
    """Convertida en proyecto pudo recibir tareas y equipo: eso ya no lo puso la semilla.

    Con catálogo se convierten las que nacen emprendidas —el Dojo y Leyenda
    7—, así que al retirar la cartera se van las que siguen siendo ideas y se
    quedan las que ya son proyectos.
    """
    sembrar_cartera(db, org.id)
    db.commit()
    quitadas = borrar_cartera(db, org.id)
    db.commit()

    sin_convertir = sum(1 for datos in IDEAS if not datos.get("proyecto"))
    assert quitadas["ideas"] == sin_convertir
    assert db.scalar(select(ProjectIdea).where(ProjectIdea.title == DOJO)) is not None
    assert _n(db, Project, Project.organization_id == org.id) == _convertibles()


def test_la_idea_del_videojuego_entra_incompleta_y_editable(db, org, catalogo):
    """Se pidió expresamente que quedara por completar y se pudiera editar.

    El panel esconde editar y borrar en cuanto una idea tiene proyecto, así
    que no convertirla no es un descuido: es lo que la deja en manos de quien
    la propuso. Y `stack` vacío es deliberado: no consta qué motor usará, y un
    motor inventado aquí se leería después como una decisión tomada.
    """
    sembrar_cartera(db, org.id)
    db.commit()

    idea = db.scalar(select(ProjectIdea).where(
        ProjectIdea.organization_id == org.id, ProjectIdea.title == STEAM,
    ))
    assert idea is not None
    assert idea.status == "new"
    assert idea.project_id is None, "convertida en proyecto ya no se podría editar desde el panel"
    assert idea.stack is None
    assert "Steam" in (idea.problem or "")


def test_leyenda_7_entra_ya_como_proyecto(db, org, catalogo):
    """Al revés que la de Roxwell: esta ya está construida y jugable.

    El repositorio existe, es público y se juega desde el navegador, así que
    tratarla como idea por evaluar sería mentir sobre su estado. Lo que sigue
    abierto —si es producto propio, el alcance de la primera versión— está
    escrito en el prompt, no fingido como resuelto.
    """
    sembrar_cartera(db, org.id)
    db.commit()

    idea = db.scalar(select(ProjectIdea).where(
        ProjectIdea.organization_id == org.id, ProjectIdea.title == LEYENDA,
    ))
    assert idea is not None
    assert idea.status == "ready"
    assert idea.project_id is not None, "ya está construido: debe nacer como proyecto"
    proyecto = db.get(Project, idea.project_id)
    assert proyecto.name == LEYENDA
    assert proyecto.organization_id == org.id
    sembrar_cartera(db, org.id)
    links = db.scalars(select(ProjectRepository).where(ProjectRepository.organization_id == org.id)).all()
    assert [(r.project_id, r.url) for r in links] == [(proyecto.id, "https://github.com/marksato13/ninjadev-juego-leyenda-7")]
    # Una edición posterior es una decisión del equipo.
    links[0].url = "https://github.com/ejemplo/otro"
    db.commit()
    sembrar_cartera(db, org.id)
    assert db.get(ProjectRepository, links[0].id).url == "https://github.com/ejemplo/otro"
    assert _n(db, ProjectRepository, ProjectRepository.organization_id == org.id) == 1
    # Lo que se afirma del juego sale del repositorio, no de suponer.
    assert "WebGL" in (idea.stack or "")
    assert "11 contra 11" in (idea.problem or "") or "11 contra 11" in (idea.prompt or "")


def test_no_toca_otra_organizacion(db, org):
    """La vecina tiene una idea con el mismo título: ni se cuenta ni se borra."""
    vecina = Organization(name="Vecina", slug="cartera-vecina")
    db.add(vecina)
    db.flush()
    suya = ProjectIdea(organization_id=vecina.id, title=DOJO, status="new")
    db.add(suya)
    db.commit()

    sembrar_cartera(db, org.id)
    db.commit()
    borrar_cartera(db, org.id)
    db.commit()

    assert db.get(ProjectIdea, suya.id) is not None
