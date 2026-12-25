"""Entradas y salidas de Sistemas del cliente. El cliente tiene su propio esquema de salida."""

from __future__ import annotations

from datetime import date
from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, Field, field_validator

from app.common.texto_sin_claves import sin_secretos

Estado = Literal["en_construccion", "en_produccion", "en_mantenimiento", "retirado"]
Plan = Literal["ninguno", "basico", "profesional", "a_medida"]
Tipo = Literal["dev", "staging", "prod"]
Metodologia = Literal["kanban", "scrum", "por_fases"]
FlujoRamas = Literal["gitflow", "trunk"]


def url_limpia(valor: str | None) -> str | None:
    if valor is None:
        return None
    valor = valor.strip()
    if not valor:
        return None
    partes = urlsplit(valor)
    if partes.scheme not in ("http", "https") or not partes.netloc:
        raise ValueError("La URL debe empezar por http:// o https://")
    if partes.username or partes.password:
        raise ValueError("La URL no puede llevar usuario ni contraseña.")
    return valor


def texto_o_nada(valor: str | None) -> str | None:
    return (valor or "").strip() or None


# --------------------------------------------------------------------------
# Esquemas de entrada
# --------------------------------------------------------------------------


class SistemaIn(BaseModel):
    client_id: int
    name: str = Field(min_length=3, max_length=160)
    description: str | None = Field(default=None, max_length=300)
    stack: str | None = Field(default=None, max_length=160)
    repository_url: str | None = Field(default=None, max_length=500)
    methodology: Metodologia | None = None
    branch_flow: FlujoRamas | None = None
    decision_url: str | None = Field(default=None, max_length=500)
    status: Estado = "en_construccion"
    warranty_until: date | None = None
    support_plan: Plan = "ninguno"
    origin_project_id: int | None = None

    @field_validator("repository_url", "decision_url")
    @classmethod
    def _repo(cls, v: str | None) -> str | None:
        return url_limpia(v)

    @field_validator("description", "stack")
    @classmethod
    def _textos(cls, v: str | None) -> str | None:
        return sin_secretos(v)


class SistemaUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=3, max_length=160)
    description: str | None = Field(default=None, max_length=300)
    stack: str | None = Field(default=None, max_length=160)
    repository_url: str | None = Field(default=None, max_length=500)
    methodology: Metodologia | None = None
    branch_flow: FlujoRamas | None = None
    decision_url: str | None = Field(default=None, max_length=500)
    status: Estado | None = None
    warranty_until: date | None = None
    support_plan: Plan | None = None
    origin_project_id: int | None = None

    @field_validator("repository_url", "decision_url")
    @classmethod
    def _repo(cls, v: str | None) -> str | None:
        return url_limpia(v)

    @field_validator("description", "stack")
    @classmethod
    def _textos(cls, v: str | None) -> str | None:
        return sin_secretos(v)


class EntornoIn(BaseModel):
    kind: Tipo
    url: str | None = Field(default=None, max_length=500)
    hosting: str | None = Field(default=None, max_length=120)
    domain_expires_at: date | None = None
    certificate_expires_at: date | None = None
    secrets_location: str | None = Field(default=None, max_length=300)
    visible_to_client: bool = False

    @field_validator("url")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        return url_limpia(v)

    @field_validator("hosting", "secrets_location")
    @classmethod
    def _textos(cls, v: str | None) -> str | None:
        return sin_secretos(v)


class EntornoUpdate(BaseModel):
    kind: Tipo | None = None
    url: str | None = Field(default=None, max_length=500)
    hosting: str | None = Field(default=None, max_length=120)
    domain_expires_at: date | None = None
    certificate_expires_at: date | None = None
    secrets_location: str | None = Field(default=None, max_length=300)
    visible_to_client: bool | None = None

    @field_validator("url")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        return url_limpia(v)

    @field_validator("hosting", "secrets_location")
    @classmethod
    def _textos(cls, v: str | None) -> str | None:
        return sin_secretos(v)


# --------------------------------------------------------------------------
# Esquemas de salida: uno para el equipo, otro (recortado) para el cliente
# --------------------------------------------------------------------------


class EntornoClienteOut(BaseModel):
    id: int
    kind: str
    url: str | None
    hosting: str | None
    domain_expires_at: date | None
    certificate_expires_at: date | None
    expiring_soon: bool
    """Dominio o certificado vence en 30 días o menos (o ya venció)."""


class EntornoEquipoOut(EntornoClienteOut):
    secrets_location: str | None
    visible_to_client: bool


class SistemaClienteOut(BaseModel):
    id: int
    client_id: int
    name: str
    description: str | None
    stack: str | None
    status: str
    warranty_until: date | None
    warranty_expiring: bool
    support_plan: str
    environments: list[EntornoClienteOut]


class SistemaEquipoOut(SistemaClienteOut):
    client_name: str | None
    repository_url: str | None
    methodology: str | None
    branch_flow: str | None
    decision_url: str | None
    origin_project_id: int | None
    environments: list[EntornoEquipoOut]  # type: ignore[assignment]
