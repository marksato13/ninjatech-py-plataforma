"""Reglas del seguimiento: qué ve cada uno, etapas, avances, equipos y lectura de GitHub."""

from __future__ import annotations

import json
from heapq import nsmallest
from typing import Literal

import httpx
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.acceso_proyecto import cargar_proyecto, proyecto_gestionable
from app.common.filtro_lineas import gestiona
from app.core import fases
from app.core.time_utils import utcnow
from app.db.models.client_site import ClientSite
from app.db.models.device import Device
from app.db.models.enums import ProjectStatus, ProjectTaskStatus, RoleCode
from app.db.models.project import Project
from app.db.models.project_member import ProjectMember
from app.db.models.project_phase import ProjectPhase
from app.db.models.project_repository import ProjectRepository
from app.db.models.project_task import ProjectTask
from app.db.models.project_tracking import ProjectDevice, ProjectUpdate
from app.db.models.user import User
from app.modules.audit.services.audit_service import AuditService
from app.modules.auth.schemas import CurrentUser
from app.modules.projects import etapas, github_sync
from app.modules.projects.planes import plan_aprobado
from app.modules.requirements import approval
from app.modules.tracking.schemas import (
    AhoraOut,
    AvanceIn,
    AvanceOut,
    CandidatoOut,
    EquipoOut,
    EquiposIn,
    EtapaIn,
    EtapaOut,
    FaseIn,
    FaseOut,
    GitHubPhaseOut,
    GitHubProgressOut,
    NextTaskOut,
    PersonaOut,
    RepoSyncOut,
    SyncOut,
    TareaFaseIn,
    VistaOut,
)

_ADMINS = {RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value}
_ENLACE_MAX = ProjectUpdate.__table__.c.link_url.type.length


def _limpio(texto: str | None) -> str | None:
    return (texto or "").strip() or None


def _linea(db: Session, p: Project) -> Literal["dev", "infra"]:
    return etapas.linea(db, p)


def _equipo_out(d: Device) -> EquipoOut:
    # Sin IP, sin serie, sin responsable: el cliente ve QUE equipo es, no como llegar a el.
    return EquipoOut(id=d.id, hostname=d.hostname, type=d.device_type, vendor=d.vendor,
                     model=d.model, status=d.status or "unknown")


def construir_vista(db: Session, p: Project, puede_gestionar: bool, *, admin: bool = False) -> VistaOut:
    linea = _linea(db, p)
    tareas = list(db.scalars(select(ProjectTask).where(ProjectTask.project_id == p.id)).all())
    hechas = [t for t in tareas if t.status == ProjectTaskStatus.DONE]
    completado = p.status == ProjectStatus.COMPLETED
    i_actual = fases.indice(p.phase)

    propias = etapas.filas(db, p.id)
    lista_fases: list[FaseOut] = []
    for i, clave in enumerate(fases.CLAVES):
        rotulo, desc = fases.ROTULOS[linea][clave]
        f = propias.get(clave)
        if f is not None and not f.enabled and clave != p.phase:
            continue  # Esta etapa no aplica a este proyecto (salvo que el plan lo haya llevado ahí).
        estado = "done" if (completado or i < i_actual) else ("current" if i == i_actual else "todo")
        de_fase = [t for t in tareas if t.phase == clave]
        hechas_fase = sum(1 for t in de_fase if t.status == ProjectTaskStatus.DONE)
        pct, origen = etapas.porcentaje(f, estado, hechas_fase, len(de_fase))
        lista_fases.append(FaseOut(
            key=clave, label=f.label if f else rotulo, description=(f.description if f else None) or desc,
            state=estado, tasks_total=len(de_fase), tasks_done=hechas_fase,
            percent=100 if completado else pct, source=origen, weight=f.weight if f else 1,
        ))
    peso = sum(x.weight for x in lista_fases)
    # Con etapas propias el avance total pondera las etapas; sin ellas, cuenta tareas como antes.
    if propias and peso:
        avance_total = round(sum(x.percent * x.weight for x in lista_fases) / peso)
    else:
        avance_total = round(100 * len(hechas) / len(tareas)) if tareas else 0

    nombres = {u.id: u for u in db.scalars(select(User).where(
        User.id.in_({t.assigned_user_id for t in tareas} | set(db.scalars(
            select(ProjectMember.user_id).where(ProjectMember.project_id == p.id)).all())))).all()}

    ahora = [AhoraOut(task_id=t.id, title=t.title,
                      person=nombres[t.assigned_user_id].full_name if t.assigned_user_id in nombres else "—",
                      phase=t.phase)
             for t in tareas if t.status == ProjectTaskStatus.IN_PROGRESS]
    # Orden estable aunque dos tareas tengan el mismo título.
    pending = (t for t in tareas if t.status == ProjectTaskStatus.PENDING and t.phase in (None, p.phase))
    proximas = [NextTaskOut(task_id=t.id, title=t.title)
                for t in nsmallest(3, pending, key=lambda task: task.id)]

    en_curso = {t.assigned_user_id for t in tareas if t.status == ProjectTaskStatus.IN_PROGRESS}
    equipo = []
    for m in db.scalars(select(ProjectMember).where(ProjectMember.project_id == p.id)).all():
        u = nombres.get(m.user_id)
        if u is None:
            continue
        mias = [t for t in tareas if t.assigned_user_id == m.user_id]
        equipo.append(PersonaOut(
            name=u.full_name, role=m.role_in_project or m.project_role,
            open_tasks=sum(1 for t in mias if t.status != ProjectTaskStatus.DONE),
            done_tasks=sum(1 for t in mias if t.status == ProjectTaskStatus.DONE),
            working_now=m.user_id in en_curso))

    ids_eq = list(db.scalars(select(ProjectDevice.device_id).where(ProjectDevice.project_id == p.id)).all())
    equipos = [_equipo_out(d) for d in db.scalars(select(Device).where(
        Device.id.in_(ids_eq), Device.organization_id == p.organization_id)).all()] if ids_eq else []

    q = select(ProjectUpdate).where(ProjectUpdate.project_id == p.id)
    if not puede_gestionar:
        q = q.where(ProjectUpdate.visible_to_client == True)  # noqa: E712
    avances = db.scalars(q.order_by(ProjectUpdate.created_at.desc(), ProjectUpdate.id.desc()).limit(40)).all()
    autores = {u.id: u.full_name for u in db.scalars(select(User).where(
        User.id.in_({a.author_user_id for a in avances if a.author_user_id}))).all()} if avances else {}

    ultima = max([a.created_at for a in avances] + [t.updated_at for t in tareas if t.updated_at], default=None)

    candidatos = None
    if puede_gestionar and p.client_id:
        ids_sedes = list(db.scalars(select(ClientSite.id).where(ClientSite.client_id == p.client_id)).all())
        if ids_sedes:
            candidatos = [CandidatoOut(**_equipo_out(d).model_dump(), linked=d.id in ids_eq)
                          for d in db.scalars(select(Device).where(
                              Device.site_id.in_(ids_sedes), Device.organization_id == p.organization_id)).all()]
        else:
            candidatos = []

    return VistaOut(
        id=p.id, name=p.name, description=p.description, line=linea,
        status=p.status.value if hasattr(p.status, "value") else str(p.status),
        phase=p.phase, paused=p.status == ProjectStatus.PAUSED,
        start_date=p.start_date.isoformat() if p.start_date else None,
        end_date=p.end_date.isoformat() if p.end_date else None,
        progress_percent=avance_total,
        tasks_total=len(tareas), tasks_done=len(hechas),
        phases=lista_fases, now=ahora, next_tasks=proximas,
        next_up=[task.title for task in proximas], team=equipo, devices=equipos,
        updates=[AvanceOut(id=a.id, kind=a.kind, phase=a.phase, title=a.title, body=a.body,
                           link_url=a.link_url, author=autores.get(a.author_user_id),
                           created_at=a.created_at, visible_to_client=a.visible_to_client)
                 for a in avances],
        last_activity_at=ultima, can_manage=puede_gestionar, candidate_devices=candidatos,
        has_client=p.client_id is not None,
        can_manage_team=admin and puede_gestionar and gestiona(db, p),
        has_github_repository=admin and bool(_github_repositories(db, p)),
    )


def _etapas_out(db: Session, p: Project) -> list[EtapaOut]:
    linea, propias = _linea(db, p), etapas.filas(db, p.id)
    salida = []
    for clave in fases.CLAVES:
        rotulo, desc = fases.ROTULOS[linea][clave]
        f = propias.get(clave)
        salida.append(EtapaOut(
            key=clave, label=f.label if f else rotulo, description=f.description if f else None,
            default_label=rotulo, default_description=desc,
            enabled=f.enabled if f else True, weight=f.weight if f else 1,
            percent=f.percent if f else None, repo_percent=f.repo_percent if f else None,
            repo_synced_at=f.repo_synced_at if f else None))
    return salida


def _admin_del_proyecto(db: Session, user: CurrentUser, project_id: int) -> Project:
    p, _ = cargar_proyecto(db, user, project_id)
    if user.role not in _ADMINS:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No tienes permiso para esto")
    return p


def _github_repositories(db: Session, p: Project) -> list[tuple[str, tuple[str, str]]]:
    repos = db.execute(select(ProjectRepository.name, ProjectRepository.url).where(
        ProjectRepository.project_id == p.id, ProjectRepository.organization_id == p.organization_id,
    ).order_by(ProjectRepository.id))
    # Un mismo proyecto puede conservar la dirección antigua y la nueva.
    unique = {}
    for name, url in repos:
        if target := github_sync.repo_de(url):
            unique.setdefault((target[0].lower(), target[1].lower()), (name, target))
    return list(unique.values())


def _read_github_progress(db: Session, p: Project) -> GitHubProgressOut:
    repos = _github_repositories(db, p)
    if not repos:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "El proyecto no tiene repositorios de GitHub")

    rotulos = {e.key: e.label for e in _etapas_out(db, p)}
    suma: dict[str, list[int]] = {}
    informe: list[RepoSyncOut] = []
    for name, (owner, nombre) in repos:
        try:
            manifiesto, hitos = github_sync.leer_repo(owner, nombre)
        except github_sync.SinConfigurar:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE,
                                "La GitHub App no está configurada en el servidor") from None
        except github_sync.NoInstalada:
            informe.append(RepoSyncOut(name=name, status="sin_app", milestones=0, manifest=False))
            continue
        except (httpx.HTTPError, KeyError, ValueError):
            informe.append(RepoSyncOut(name=name, status="error", milestones=0, manifest=False))
            continue
        for clave, (cerrados, total) in github_sync.conteos(manifiesto, hitos, rotulos).items():
            acc = suma.setdefault(clave, [0, 0])
            acc[0] += cerrados
            acc[1] += total
        informe.append(RepoSyncOut(name=name, status="ok", milestones=len(hitos), manifest=manifiesto is not None))

    # Los conteos parciales no representan el avance del proyecto.
    progress = {}
    if all(x.status == "ok" for x in informe):
        progress = {key: GitHubPhaseOut(closed=closed, total=total, percent=round(100 * closed / total))
                    for key, (closed, total) in suma.items()}
    return GitHubProgressOut(github_phases=progress, repositories=informe)


# --------------------------------------------------------------------------
# Operaciones
# --------------------------------------------------------------------------


def ver_seguimiento(db: Session, user: CurrentUser, project_id: int) -> VistaOut:
    p, puede = cargar_proyecto(db, user, project_id)
    return construir_vista(db, p, puede, admin=user.role in _ADMINS)


def cambiar_fase(db: Session, user: CurrentUser, project_id: int, payload: FaseIn) -> VistaOut:
    p = proyecto_gestionable(db, user, project_id)
    if not fases.es_valida(payload.phase):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY,
                            f"Fase desconocida. Las validas son: {', '.join(fases.CLAVES)}.")
    if not etapas.activa(db, p, payload.phase):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Esa etapa no aplica a este proyecto")
    # Mismo bloqueo que el plan: si alguien lo aprueba a la vez, se espera y se vuelve a mirar.
    db.execute(select(Project.id).where(Project.id == p.id).with_for_update())
    db.refresh(p)
    if payload.phase != p.phase:
        if plan_aprobado(db, p.id):
            raise HTTPException(status.HTTP_409_CONFLICT, "La fase la lleva el plan: cierra o reabre sus pasos")
        approval.ensure_phase_advance(db, p, payload.phase)
        anterior, p.phase = p.phase, payload.phase
        rotulo = etapas.rotulo(db, p, payload.phase)
        db.add(ProjectUpdate(
            organization_id=p.organization_id, project_id=p.id, author_user_id=user.id,
            kind="phase_change", phase=payload.phase, title=f"Pasamos a: {rotulo}",
            body=_limpio(payload.note), visible_to_client=True))
        AuditService(db).record(
            organization_id=p.organization_id, action="update", entity_type="project_phase",
            entity_id=str(p.id), user_id=user.id,
            metadata_json=f'{{"de": "{anterior}", "a": "{payload.phase}"}}')
        db.commit()
    return construir_vista(db, p, True, admin=user.role in _ADMINS)


def ver_etapas(db: Session, user: CurrentUser, project_id: int) -> list[EtapaOut]:
    return _etapas_out(db, _admin_del_proyecto(db, user, project_id))


def editar_etapas(db: Session, user: CurrentUser, project_id: int, payload: list[EtapaIn]) -> list[EtapaOut]:
    p = _admin_del_proyecto(db, user, project_id)
    approval.lock_project(db, p)
    claves = [e.key for e in payload]
    if not payload or len(set(claves)) != len(claves) or any(not fases.es_valida(c) for c in claves):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY,
                            f"Cada etapa una vez, y solo estas: {', '.join(fases.CLAVES)}.")
    propias = etapas.filas(db, p.id)
    activas = {c for c in fases.CLAVES if (propias[c].enabled if c in propias else True)}
    for e in payload:
        (activas.add if e.enabled else activas.discard)(e.key)
    if not activas:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Al menos una etapa tiene que aplicar")
    if p.phase not in activas:
        raise HTTPException(status.HTTP_409_CONFLICT,
                            "El proyecto está en esa etapa: muévelo a otra antes de quitarla")
    gate = p.requirement_approval_phase
    if gate is not None and (gate not in activas or not any(approval.beyond_gate(p, c) for c in activas)):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ajusta primero la etapa que requiere aprobación.")
    if sum(e.weight for e in payload if e.enabled) == 0 and all(
            (propias[c].weight if c in propias else 1) == 0 for c in activas - set(claves)):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Alguna etapa activa tiene que pesar")

    cambios = []
    for e in payload:
        f = propias.get(e.key)
        if f is None:
            f = ProjectPhase(organization_id=p.organization_id, project_id=p.id, key=e.key)
            db.add(f)
        f.label, f.description = e.label.strip(), (e.description or "").strip() or None
        f.enabled, f.weight, f.percent = e.enabled, e.weight, e.percent
        f.updated_by, f.updated_at = user.id, utcnow()
        cambios.append(e.key)
    AuditService(db).record(
        organization_id=p.organization_id, action="update", entity_type="project_phases",
        entity_id=str(p.id), user_id=user.id, metadata_json=json.dumps({"etapas": cambios}))
    db.commit()
    return _etapas_out(db, p)


def get_github_progress(db: Session, user: CurrentUser, project_id: int) -> GitHubProgressOut:
    return _read_github_progress(db, _admin_del_proyecto(db, user, project_id))


def sincronizar_github(db: Session, user: CurrentUser, project_id: int) -> SyncOut:
    p = _admin_del_proyecto(db, user, project_id)
    result = _read_github_progress(db, p)
    suma, informe = result.github_phases, result.repositories
    if all(x.status == "ok" for x in informe):
        propias, ahora = etapas.filas(db, p.id), utcnow()
        linea = _linea(db, p)
        for clave in fases.CLAVES:
            f = propias.get(clave)
            if clave not in suma and f is None:
                continue
            if f is None:
                f = ProjectPhase(organization_id=p.organization_id, project_id=p.id, key=clave,
                                 label=fases.ROTULOS[linea][clave][0], enabled=True, weight=1)
                db.add(f)
            progress = suma.get(clave)
            # Un hito que desapareció deja la etapa sin dato del repo: vuelve a calcularse.
            f.repo_percent = progress.percent if progress else None
            f.repo_synced_at = ahora
        AuditService(db).record(
            organization_id=p.organization_id, action="update", entity_type="project_phases_sync",
            entity_id=str(p.id), user_id=user.id,
            metadata_json=json.dumps({"etapas": sorted(suma), "repos": [x.status for x in informe]}))
        db.commit()
    return SyncOut(phases=_etapas_out(db, p), github_phases=suma, repositories=informe)


def publicar_avance(db: Session, user: CurrentUser, project_id: int, payload: AvanceIn) -> VistaOut:
    p = proyecto_gestionable(db, user, project_id)
    titulo = payload.title.strip()
    if len(titulo) < 3:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "El título necesita al menos 3 caracteres")
    enlace = str(payload.link_url) if payload.link_url else None
    if enlace and len(enlace) > _ENLACE_MAX:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY,
                            f"El enlace admite como máximo {_ENLACE_MAX} caracteres")
    avance = ProjectUpdate(
        organization_id=p.organization_id, project_id=p.id, author_user_id=user.id,
        kind=payload.kind, phase=p.phase, title=titulo, body=_limpio(payload.body),
        link_url=enlace, visible_to_client=payload.visible_to_client)
    db.add(avance)
    db.flush()
    AuditService(db).record(
        organization_id=p.organization_id, action="create", entity_type="project_update",
        entity_id=str(avance.id), user_id=user.id, metadata_json=json.dumps({
            "proyecto": p.id, "tipo": avance.kind, "visible_para_el_cliente": avance.visible_to_client}))
    return construir_vista(db, p, True, admin=user.role in _ADMINS)


def fijar_equipos(db: Session, user: CurrentUser, project_id: int, payload: EquiposIn) -> VistaOut:
    p = proyecto_gestionable(db, user, project_id)
    pedidos = set(payload.device_ids)
    if pedidos:
        # Solo equipos de las sedes DEL CLIENTE de este proyecto: ni de otro cliente ni de
        # otra organizacion. Un id ajeno se trata como inexistente.
        sedes = db.scalars(select(ClientSite.id).where(ClientSite.client_id == p.client_id)).all()
        validos = set(db.scalars(select(Device.id).where(
            Device.id.in_(pedidos), Device.organization_id == p.organization_id, Device.site_id.in_(list(sedes) or [-1]))).all())
        if validos != pedidos:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Equipo no encontrado")
    actuales = {d.device_id: d for d in db.scalars(
        select(ProjectDevice).where(ProjectDevice.project_id == p.id)).all()}
    for did, fila in actuales.items():
        if did not in pedidos:
            db.delete(fila)
    agregados, quitados = sorted(pedidos - set(actuales)), sorted(set(actuales) - pedidos)
    for did in agregados:
        db.add(ProjectDevice(project_id=p.id, device_id=did))
    if agregados or quitados:
        AuditService(db).record(
            organization_id=p.organization_id, action="update", entity_type="project_devices",
            entity_id=str(p.id), user_id=user.id,
            metadata_json=json.dumps({"agregados": agregados, "quitados": quitados}))
    return construir_vista(db, p, True, admin=user.role in _ADMINS)


def fase_de_tarea(db: Session, user: CurrentUser, task_id: int, payload: TareaFaseIn) -> dict:
    t = db.get(ProjectTask, task_id)
    if t is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Tarea no encontrada")
    p = proyecto_gestionable(db, user, t.project_id)  # 404 si el proyecto no es suyo, 403 si es cliente
    if payload.phase is not None and not fases.es_valida(payload.phase):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Fase desconocida.")
    if payload.phase != t.phase:
        anterior, t.phase = t.phase, payload.phase
        AuditService(db).record(
            organization_id=p.organization_id, action="update", entity_type="project_task_phase",
            entity_id=str(t.id), user_id=user.id, metadata_json=json.dumps({"de": anterior, "a": t.phase}))
    return {"id": t.id, "phase": t.phase}
