"""Entradas y salidas de Soluciones."""

from __future__ import annotations

from typing import Annotated

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, model_validator

Nombre = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=120)]
Texto = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]


class ProyectoOut(BaseModel):
    id: int
    name: str
    status: str
    client_id: int | None
    client_name: str | None


class PosibleClienteOut(BaseModel):
    id: int
    company_name: str | None
    contact_name: str
    status: str


class SolucionOut(BaseModel):
    id: int
    name: str
    description: str | None
    is_active: bool
    projects: list[ProyectoOut]
    prospects: list[PosibleClienteOut]


class SolucionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Nombre
    description: Texto | None = None
    is_active: bool = True


class ElementosIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_ids: list[int] = Field(max_length=500)
    lead_ids: list[int] = Field(max_length=500)


class PosibleClienteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    company_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=150)] | None = None
    contact_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=150)]
    email: EmailStr | None = None
    phone: Annotated[str, StringConstraints(strip_whitespace=True, max_length=50)] | None = None
    message: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None

    @model_validator(mode="after")
    def _localizable(self):
        if not self.email and not self.phone:
            raise ValueError("Escribe un correo o un teléfono")
        return self


class RelacionadosOut(BaseModel):
    same_client: list[ProyectoOut]
    by_solution: list[SolucionOut]
