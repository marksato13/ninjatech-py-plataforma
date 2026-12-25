"""Certificaciones del equipo.

La formacion se hace fuera (Fortinet NSE, Cisco NetAcad, AWS Skill Builder...).
Aqui se registra el resultado y se adjunta el certificado para que el
super_admin lo valide; el cliente ve, en su proyecto, al personal asignado con
sus certificaciones validadas y vigentes.

    GET  /user-certifications/                    las mias (admin: las de la organizacion)
    POST /user-certifications/                    registrar
    PUT  /user-certifications/{id}                editar (revoca la validacion si cambia algo material)
    POST /user-certifications/{id}/verify         validar o rechazar (super_admin)
    POST /user-certifications/{id}/file           adjuntar el certificado (PDF o imagen)
    GET  /user-certifications/{id}/file           descargarlo (duenio o admin; nunca el cliente)
    GET  /user-certifications/matrix              admin: capacidades validadas del equipo
    GET  /projects/{id}/team-certifications       el equipo del proyecto, para el cliente
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.common.accesos import require_capacidad
from app.common.deps.auth import CurrentUser, get_current_user, require_roles
from app.common.deps.database import get_db
from app.modules.certifications.schemas import (
    FilaMatriz,
    MiembroCertificado,
    UserCertificationCreate,
    UserCertificationRead,
    UserCertificationUpdate,
    UserCertificationVerify,
)
from app.modules.certifications.services import certification_service as service
from app.modules.certifications.services.certification_service import ADMINS, STAFF

router = APIRouter(prefix="/user-certifications", tags=["certifications"])
equipo_router = APIRouter(prefix="/projects", tags=["certifications"])


@router.get("/matrix", response_model=list[FilaMatriz])
def team_matrix(
    current_user: CurrentUser = Depends(require_roles(*ADMINS)),
    db: Session = Depends(get_db),
) -> list[FilaMatriz]:
    """Capacidades validadas del equipo: una fila por persona del staff."""
    return service.team_matrix(db, current_user)


@router.get("/", response_model=list[UserCertificationRead])
def list_user_certifications(
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[UserCertificationRead]:
    return service.list_user_certifications(db, current_user)


@router.post(
    "/", response_model=UserCertificationRead, status_code=status.HTTP_201_CREATED
)
def create_user_certification(
    payload: UserCertificationCreate,
    current_user: CurrentUser = Depends(require_roles(*STAFF)),
    db: Session = Depends(get_db),
) -> UserCertificationRead:
    return service.create_user_certification(db, current_user, payload)


@router.put("/{cert_id}", response_model=UserCertificationRead)
def update_user_certification(
    cert_id: int,
    payload: UserCertificationUpdate,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserCertificationRead:
    return service.update_user_certification(db, current_user, cert_id, payload)


@router.post("/{cert_id}/verify", response_model=UserCertificationRead)
def verify_user_certification(
    cert_id: int,
    payload: UserCertificationVerify,
    current_user: CurrentUser = Depends(require_capacidad("training.verify_certifications")),
    db: Session = Depends(get_db),
) -> UserCertificationRead:
    return service.verify_user_certification(db, current_user, cert_id, payload)


@router.post("/{cert_id}/file", response_model=UserCertificationRead)
async def upload_certificate_file(
    cert_id: int,
    file: UploadFile = File(...),
    current_user: CurrentUser = Depends(require_roles(*STAFF)),
    db: Session = Depends(get_db),
) -> UserCertificationRead:
    """Adjunta (o reemplaza) el certificado: PDF, PNG, JPG o WEBP, hasta 5 MB.

    Cambiar el archivo de una certificacion ya resuelta la devuelve a pendiente:
    lo que se valido fue el archivo anterior.
    """
    return await service.upload_certificate_file(db, current_user, cert_id, file)


@router.get("/{cert_id}/file")
def download_certificate_file(
    cert_id: int,
    current_user: CurrentUser = Depends(require_roles(*STAFF)),
    db: Session = Depends(get_db),
) -> FileResponse:
    return service.download_certificate_file(db, current_user, cert_id)


@equipo_router.get(
    "/{project_id}/team-certifications", response_model=list[MiembroCertificado]
)
def project_team_certifications(
    project_id: int,
    current_user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[MiembroCertificado]:
    """El equipo asignado al proyecto con sus certificaciones validadas y vigentes.

    Pensado para el cliente: no lleva adjuntos, ni codigos de credencial, ni
    correos. Un proyecto ajeno (otra organizacion u otro cliente) da 404.
    """
    return service.project_team_certifications(db, current_user, project_id)
