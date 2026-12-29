from datetime import datetime
from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator

from app.common.schemas.base import ORMModel
from app.modules.services.schemas.offer import OfferType, Readiness, Tool


class ServiceRead(ORMModel):
    id: int
    title: str
    slug: str
    category: str | None = None
    summary: str | None = None
    description: str | None = None
    price_label: str | None = None
    is_public: bool = True
    active: bool
    readiness: Readiness | None = None
    training_goal: str | None = None
    tools: list[str] | None = None
    offer_type: OfferType | None = None
    line_id: int | None = None
    # Area del servicio: el panel lo usa para filtrar por modo Ninja Sec / Ninja Dev.
    area_id: int | None = None


class ServiceArea(ORMModel):
    area_id: int = Field(gt=0)


class NewPackageService(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(min_length=2, max_length=120)
    slug: str = Field(min_length=2, max_length=120, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")
    tools: list[Tool] = Field(default_factory=list, max_length=20)
    training_goal: str | None = Field(default=None, min_length=1, max_length=500)


class PackagePart(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    service_id: int | None = Field(default=None, gt=0)
    new_service: NewPackageService | None = None
    quantity: int = Field(gt=0, le=100000)
    unit: str = Field(min_length=1, max_length=32)
    duration_months: int | None = Field(default=None, gt=0, le=120)

    @model_validator(mode="after")
    def single_source(self):
        if (self.service_id is None) == (self.new_service is None):
            raise ValueError("Elige un servicio existente o crea uno nuevo")
        return self


class ServiceCreate(ORMModel):
    package_parts: list[PackagePart] | None = Field(default=None, min_length=1, max_length=20)
    readiness: Readiness | None = None
    training_goal: str | None = Field(default=None, max_length=500)
    tools: list[Tool] = Field(default_factory=list, max_length=20)
    offer_type: OfferType | None = None
    area_id: int | None = Field(default=None, gt=0)
    title: str = Field(min_length=2, max_length=120)
    slug: str = Field(min_length=2, max_length=120)
    category: str | None = Field(default=None, max_length=80)
    summary: str | None = Field(default=None, max_length=255)
    description: str | None = Field(default=None, max_length=1000)
    price_label: str | None = Field(default=None, max_length=80)
    is_public: bool = True
    active: bool = True


class ServiceRequestRead(ORMModel):
    id: int
    service_id: int
    requester_name: str
    requester_email: str
    status: str
    request_type: str | None = None
    message: str | None = None
    client_id: int | None = None
    project_id: int | None = None
    # La del servicio. Solo la recibe el equipo.
    line_id: int | None = None
    # Era `str`: la base devuelve datetime y crear cualquier solicitud daba 500
    # despues de guardarla. En JSON sigue saliendo como texto ISO 8601.
    created_at: datetime | None = None


class ServiceRequestUpdate(ORMModel):
    status: str


class ServiceRequestConvert(ORMModel):
    """Datos para convertir una solicitud en proyecto.

    `client_id` solo hace falta si la solicitud llego del formulario publico (sin
    cliente); si ya tiene uno, se usa ese y este campo se ignora.
    """

    project_type_id: int
    client_id: int | None = None
    name: str | None = Field(default=None, min_length=3, max_length=160)
    description: str | None = Field(default=None, max_length=255)


class ServiceRequestCreate(ORMModel):
    service_id: int
    client_id: int | None = None
    requester_name: str = Field(min_length=2, max_length=150)
    requester_email: EmailStr
    request_type: str | None = Field(default=None, max_length=80)
    message: str | None = Field(default=None, min_length=5, max_length=1000)
