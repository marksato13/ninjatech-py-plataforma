"""Lo que entra y sale del registro de horas. Nada de esto llega al cliente."""

from __future__ import annotations

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, model_validator

# Un día no tiene más minutos; la suma por persona y día se comprueba en el servicio.
MAX_MINUTOS = 1440
MAX_NOTA = 500


class HorasIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    task_id: int | None = None
    work_order_id: int | None = None
    work_date: date
    minutes: int = Field(gt=0, le=MAX_MINUTOS)
    note: str | None = Field(default=None, max_length=MAX_NOTA)

    @model_validator(mode="after")
    def _una_sola_cosa(self) -> "HorasIn":
        if (self.task_id is None) == (self.work_order_id is None):
            raise ValueError("Elige una tarea o una orden de trabajo, no las dos.")
        return self


class HorasUpdate(BaseModel):
    """Corregir: qué día, cuánto o la nota. A qué se dedicó no cambia; para eso se quita y se anota otra."""

    model_config = ConfigDict(extra="forbid")

    work_date: date | None = None
    minutes: int | None = Field(default=None, gt=0, le=MAX_MINUTOS)
    note: str | None = Field(default=None, max_length=MAX_NOTA)


class HorasOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    task_id: int | None
    work_order_id: int | None
    project_id: int | None
    work_date: date
    minutes: int
    note: str | None
    # Para mostrar sin otra consulta: «Tarea #12 · Revisar» u «OT-0004 · Cambio de switch».
    item_label: str
    created_at: datetime
    updated_at: datetime


class TotalHorasOut(BaseModel):
    user_id: int
    user_name: str
    project_id: int | None
    project_name: str | None
    minutes: int
