from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.db.models.enums import RoleCode
from app.modules.compliance.schemas import ControlStatusRead, ControlStatusUpdate, SoaSummary
from app.modules.compliance.services.configuration_evidence import ConfigurationEvidence, get_configuration_evidence
from app.modules.compliance.services.device_evidence import DeviceEvidence, get_device_evidence
from app.modules.compliance.services.incident_evidence import IncidentEvidence, get_incident_evidence
from app.modules.compliance.services.portal_access_evidence import PortalAccessEvidence, get_portal_access_evidence
from app.modules.compliance.services.review_evidence import ReviewEvidence, get_review_evidence
from app.modules.compliance.services.soa_export import exportar_soa
from app.modules.compliance.services.soa_service import ComplianceService

router = APIRouter(prefix="/compliance", tags=["compliance"])

_READ_ROLES = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
_WRITE_ROLES = (RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)


@router.get("/controls", response_model=list[ControlStatusRead])
def list_controls(
    client_id: int,
    current_user: CurrentUser = Depends(require_roles(*_READ_ROLES)),
    db: Session = Depends(get_db),
) -> list[ControlStatusRead]:
    return ComplianceService(db, current_user).list_controls(client_id)


@router.get("/soa", response_model=SoaSummary)
def get_soa(
    client_id: int,
    current_user: CurrentUser = Depends(require_roles(*_READ_ROLES)),
    db: Session = Depends(get_db),
) -> SoaSummary:
    return ComplianceService(db, current_user).soa_summary(client_id)


@router.get("/soa/export-xlsx")
def export_soa_xlsx(
    client_id: int,
    current_user: CurrentUser = Depends(require_roles(*_READ_ROLES)),
    db: Session = Depends(get_db),
) -> Response:
    """24-P3 · requisito 28: la SoA del cliente en XLSX, con el mismo alcance que `/soa`."""
    contenido, nombre = exportar_soa(db, current_user, client_id)
    return Response(
        content=contenido,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{nombre}"'},
    )


@router.get("/evidence/devices", response_model=DeviceEvidence)
def read_device_evidence(
    client_id: int,
    current_user: CurrentUser = Depends(require_roles(*_READ_ROLES)),
    db: Session = Depends(get_db),
) -> DeviceEvidence:
    return get_device_evidence(db, current_user, client_id)


@router.get("/evidence/incidents", response_model=IncidentEvidence)
def read_incident_evidence(
    client_id: int,
    current_user: CurrentUser = Depends(require_roles(*_READ_ROLES)),
    db: Session = Depends(get_db),
) -> IncidentEvidence:
    return get_incident_evidence(db, current_user, client_id)


@router.get("/evidence/findings", response_model=ReviewEvidence)
def read_review_evidence(
    client_id: int,
    current_user: CurrentUser = Depends(require_roles(*_READ_ROLES)),
    db: Session = Depends(get_db),
) -> ReviewEvidence:
    return get_review_evidence(db, current_user, client_id)


@router.get("/evidence/configurations", response_model=ConfigurationEvidence)
def read_configuration_evidence(
    client_id: int,
    current_user: CurrentUser = Depends(require_roles(*_READ_ROLES)),
    db: Session = Depends(get_db),
) -> ConfigurationEvidence:
    return get_configuration_evidence(db, current_user, client_id)


@router.get("/evidence/portal-access", response_model=PortalAccessEvidence)
def read_portal_access_evidence(
    client_id: int,
    current_user: CurrentUser = Depends(require_roles(*_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> PortalAccessEvidence:
    return get_portal_access_evidence(db, current_user, client_id)


@router.put("/controls/{control_id}", response_model=ControlStatusRead)
def update_control_status(
    control_id: int,
    client_id: int,
    payload: ControlStatusUpdate,
    current_user: CurrentUser = Depends(require_roles(*_WRITE_ROLES)),
    db: Session = Depends(get_db),
) -> ControlStatusRead:
    return ComplianceService(db, current_user).update_status(client_id, control_id, payload)
