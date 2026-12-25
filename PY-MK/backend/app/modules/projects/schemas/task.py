from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.common.schemas.base import ORMModel


class TaskEvidence(ORMModel):
    kind: Literal["ticket", "finding"]
    id: int
    title: str
    review_id: int | None = None


class EvidenceFields(ORMModel):
    ticket_id: int | None = Field(None, ge=1)
    finding_id: int | None = Field(None, ge=1)

    @model_validator(mode="after")
    def one_source(self):
        if self.ticket_id is not None and self.finding_id is not None:
            raise ValueError("Elige un ticket o un hallazgo.")
        return self


class ProjectTaskRead(ORMModel):
    evidence: TaskEvidence | None = None
    id: int
    organization_id: int
    project_id: int
    project_name: str
    assigned_user_id: int
    assigned_user_name: str
    title: str
    description: str | None = None
    status: str
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ProjectTaskCreate(EvidenceFields):
    project_id: int
    assigned_user_id: int
    # Precondición de la delegación desde el selector de equipo de Mis tareas.
    expected_member_id: int | None = None
    title: str
    description: str | None = None
    status: str = "pending"


class ProjectTaskUpdate(EvidenceFields):
    expected_member_id: int | None = None
    title: str | None = None
    description: str | None = None
    status: str | None = None
    assigned_user_id: int | None = None


class TaskStatusIn(BaseModel):
    status: str
