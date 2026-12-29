"""Borradores, aprobación e historial de un servicio."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.services.schemas.capability import MinimumSkillLevel, PersonalService, ServiceCapabilities
from app.modules.services.schemas.revision import (
    OpenRevision,
    ServiceDraftAction,
    ServiceDraftReturn,
    ServiceDraftWrite,
    ServiceRevisions,
)
from app.modules.services.services import capability_service as capabilities
from app.modules.services.services import revision_service as service

router = APIRouter(prefix="/services", tags=["services"])

editor = require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
aprobador = require_roles(RoleCode.SUPER_ADMIN.value)


@router.get("/revisions/open", response_model=list[OpenRevision])
def open_revisions(user: CurrentUser = Depends(editor), db: Session = Depends(get_db)):
    """Servicios con cambios sin publicar, para señalarlos en el catálogo."""
    return service.open_revisions(db, user)


@router.get("/{service_id}/revisions", response_model=ServiceRevisions)
def read_revisions(service_id: int, user: CurrentUser = Depends(editor), db: Session = Depends(get_db)):
    return service.read_revisions(db, user, service_id)


@router.put("/{service_id}/draft", response_model=ServiceRevisions)
def save_draft(service_id: int, payload: ServiceDraftWrite, user: CurrentUser = Depends(editor),
               db: Session = Depends(get_db)):
    return service.save_draft(db, user, service_id, payload)


@router.post("/{service_id}/draft/submit", response_model=ServiceRevisions)
def submit_draft(service_id: int, payload: ServiceDraftAction, user: CurrentUser = Depends(editor),
                 db: Session = Depends(get_db)):
    return service.submit_draft(db, user, service_id, payload)


@router.post("/{service_id}/draft/publish", response_model=ServiceRevisions)
def publish_draft(service_id: int, payload: ServiceDraftAction, user: CurrentUser = Depends(aprobador),
                  db: Session = Depends(get_db)):
    return service.publish_draft(db, user, service_id, payload)


@router.post("/{service_id}/draft/return", response_model=ServiceRevisions)
def return_draft(service_id: int, payload: ServiceDraftReturn, user: CurrentUser = Depends(aprobador),
                 db: Session = Depends(get_db)):
    return service.return_draft(db, user, service_id, payload)


@router.delete("/{service_id}/draft", response_model=ServiceRevisions)
def discard_draft(service_id: int, edit_version: int = Query(ge=1), user: CurrentUser = Depends(editor),
                  db: Session = Depends(get_db)):
    return service.discard_draft(db, user, service_id, edit_version)


@router.post("/{service_id}/revisions/{revision_id}/restore", response_model=ServiceRevisions)
def restore_revision(service_id: int, revision_id: int, user: CurrentUser = Depends(editor),
                     db: Session = Depends(get_db)):
    """Copia una versión anterior a un borrador nuevo. Vuelve a la web por la misma aprobación."""
    return service.restore_revision(db, user, service_id, revision_id)


@router.get("/my-capabilities", response_model=list[PersonalService])
def my_capabilities(
    user: CurrentUser = Depends(require_roles(RoleCode.COLLABORATOR.value, RoleCode.PARTNER.value)),
    db: Session = Depends(get_db),
):
    return capabilities.personal_services(db, user)


@router.get("/{service_id}/capabilities", response_model=ServiceCapabilities)
def read_capabilities(service_id: int, user: CurrentUser = Depends(editor), db: Session = Depends(get_db)):
    return capabilities.read(db, user, service_id)


@router.put("/{service_id}/capabilities/skills/{skill_id}", status_code=204, response_class=Response)
def link_skill(service_id: int, skill_id: int, payload: MinimumSkillLevel,
               user: CurrentUser = Depends(editor), db: Session = Depends(get_db)) -> Response:
    capabilities.set_skill(db, user, service_id, skill_id, payload.minimum_level)
    return Response(status_code=204)


@router.delete("/{service_id}/capabilities/skills/{skill_id}", status_code=204, response_class=Response)
def unlink_skill(service_id: int, skill_id: int,
                 user: CurrentUser = Depends(editor), db: Session = Depends(get_db)) -> Response:
    capabilities.set_skill(db, user, service_id, skill_id, None)
    return Response(status_code=204)


@router.put("/{service_id}/capabilities/profiles/{user_id}", status_code=204, response_class=Response)
def link_provider(service_id: int, user_id: int,
                  user: CurrentUser = Depends(editor), db: Session = Depends(get_db)) -> Response:
    capabilities.set_provider(db, user, service_id, user_id, linked=True)
    return Response(status_code=204)


@router.delete("/{service_id}/capabilities/profiles/{user_id}", status_code=204, response_class=Response)
def unlink_provider(service_id: int, user_id: int,
                    user: CurrentUser = Depends(editor), db: Session = Depends(get_db)) -> Response:
    capabilities.set_provider(db, user, service_id, user_id, linked=False)
    return Response(status_code=204)
