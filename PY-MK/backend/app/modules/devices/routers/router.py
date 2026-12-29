import io
import json
from datetime import datetime

from app.core.time_utils import utcnow

from fastapi import APIRouter, Depends, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.common.deps.auth import CurrentUser, require_roles
from app.common.deps.database import get_db
from app.modules.reports.services.exports import record_export
from app.db.models.enums import RoleCode
from app.modules.alerts.services.schedule import LIMA
from app.modules.audit.services.audit_service import AuditService
from app.modules.devices.schemas import (
    CandidateConnection,
    DeduceConnectionsRequest,
    DeviceCreate,
    DeviceRead,
    DeviceUpdate,
    TopologyResponse,
)
from app.modules.devices.services.device_service import DeviceService
from app.modules.devices.services.inventory_sheet import COLUMNAS_CLIENTE, build_devices_workbook, tipo_portal
from app.modules.devices.services.topology_service import TopologyService

router = APIRouter(prefix="/devices", tags=["devices"])


# ---------------------------------------------------------------------------
# Rutas estáticas primero (antes de /{device_id})
# ---------------------------------------------------------------------------

@router.get("/export-xlsx")
def export_devices_xlsx(
    client_id: int | None = None,
    integration_id: int | None = None,
    site_id: int | None = None,
    device_status: str | None = None,
    device_type: str | None = None,
    criticality: str | None = None,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    svc = DeviceService(db, current_user)
    devices = svc.query_for_export(client_id, integration_id, site_id, device_status, device_type, criticality)

    wb = build_devices_workbook(devices)
    buffer = io.BytesIO()
    wb.save(buffer)
    buffer.seek(0)

    filename = f"inventario_{utcnow().strftime('%Y%m%d_%H%M%S')}.xlsx"
    record_export(db, current_user, "device.export", client_id, f"count:{len(devices)}")
    return StreamingResponse(
        buffer,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/mine/export-xlsx")
def export_my_devices_xlsx(
    site_id: int | None = None,
    device_status: str | None = None,
    tipo: str | None = None,
    current_user: CurrentUser = Depends(require_roles(RoleCode.CLIENT.value)),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    """D-30: el cliente descarga su inventario con los filtros que eligió.

    La empresa sale de la sesión: no hay parámetro de cliente y uno que llegue se ignora.
    Las columnas son las de la tabla del portal, ni una más.
    """
    devices = DeviceService(db, current_user).list(None, None, site_id, device_status)
    if tipo:
        devices = [d for d in devices if tipo_portal(d.device_type) == tipo]
    devices.sort(key=lambda d: ((d.hostname or "").lower(), d.id))

    wb = build_devices_workbook(devices, COLUMNAS_CLIENTE)
    buffer = io.BytesIO()
    wb.save(buffer)
    buffer.seek(0)

    AuditService(db).record(
        current_user.organization_id, "device.client_export", "devices", f"count:{len(devices)}",
        current_user.id, metadata_json=json.dumps(
            {"site_id": site_id, "device_status": device_status, "tipo": tipo, "count": len(devices)}
        ),
    )
    filename = f"mi_inventario_{datetime.now(LIMA).strftime('%Y%m%d')}.xlsx"
    return StreamingResponse(
        buffer,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------------------------------------------------------------------
# Topología por cliente
# ---------------------------------------------------------------------------

@router.get("/topology", response_model=TopologyResponse)
def get_topology(
    client_id: int,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> TopologyResponse:
    """Devuelve nodes + edges + clusters para diagramar la topología del cliente."""
    return TopologyService(db, current_user).build(client_id)


@router.get("/topology/export/pdf")
def export_topology_pdf(
    client_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    """23-P4: PDF combinando diagrama (ReportLab) + tabla de inventario."""
    from app.modules.devices.services.topology_pdf import generate_topology_pdf

    topology = TopologyService(db, current_user).build(client_id)
    pdf_bytes = generate_topology_pdf(topology)
    AuditService(db).record(
        current_user.organization_id,
        "topology.exported_pdf",
        "devices",
        f"client:{client_id}",
        current_user.id,
    )
    filename = f"topologia_{client_id}_{utcnow().strftime('%Y%m%d_%H%M%S')}.pdf"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/{device_id}/topology/deduce-connections", response_model=list[CandidateConnection])
def deduce_connections(
    device_id: int,
    payload: DeduceConnectionsRequest,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> list[CandidateConnection]:
    """23-P4: candidatos de `device_connections` deducidos de un parseo, para
    revisión antes de aplicarlos (ver docstring de `TopologyService.deduce_connections`)."""
    return TopologyService(db, current_user).deduce_connections(device_id, payload)


# ---------------------------------------------------------------------------
# Listado y creación
# ---------------------------------------------------------------------------

@router.get("/", response_model=list[DeviceRead])
def list_devices(
    client_id: int | None = None,
    integration_id: int | None = None,
    site_id: int | None = None,
    device_status: str | None = None,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> list[DeviceRead]:
    devices = DeviceService(db, current_user).list(client_id, integration_id, site_id, device_status)
    return [DeviceRead.model_validate(d) for d in devices]


@router.post("/", response_model=DeviceRead, status_code=status.HTTP_201_CREATED)
def create_device(
    payload: DeviceCreate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> DeviceRead:
    return DeviceRead.model_validate(DeviceService(db, current_user).create(payload))


# ---------------------------------------------------------------------------
# Rutas con path param — siempre al final
# ---------------------------------------------------------------------------

@router.get("/{device_id}", response_model=DeviceRead)
def get_device(
    device_id: int,
    current_user: CurrentUser = Depends(
        require_roles(
            RoleCode.SUPER_ADMIN.value,
            RoleCode.ADMIN.value,
            RoleCode.COLLABORATOR.value,
            RoleCode.CLIENT.value,
        )
    ),
    db: Session = Depends(get_db),
) -> DeviceRead:
    return DeviceRead.model_validate(DeviceService(db, current_user).get_or_404(device_id))


@router.patch("/{device_id}", response_model=DeviceRead)
def update_device(
    device_id: int,
    payload: DeviceUpdate,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value, RoleCode.COLLABORATOR.value)
    ),
    db: Session = Depends(get_db),
) -> DeviceRead:
    return DeviceRead.model_validate(DeviceService(db, current_user).update(device_id, payload))


@router.delete("/{device_id}", response_model=DeviceRead)
def retire_device(
    device_id: int,
    current_user: CurrentUser = Depends(
        require_roles(RoleCode.SUPER_ADMIN.value, RoleCode.ADMIN.value)
    ),
    db: Session = Depends(get_db),
) -> DeviceRead:
    """Soft-delete — marca el activo como 'retired', no elimina físicamente."""
    return DeviceRead.model_validate(DeviceService(db, current_user).retire(device_id))
