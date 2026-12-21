from datetime import date, datetime

from pydantic import field_validator

from app.common.schemas.base import ORMModel

VALID_FRAMEWORKS = {"cobit_2019", "iso_27001", "iso_19011", "custom"}
VALID_AUDIT_TYPES = {"internal", "external", "certification", "follow_up"}
VALID_STATUSES = {"planned", "in_progress", "reporting", "closed"}
VALID_OPINIONS = {"satisfactory", "with_observations", "unsatisfactory"}


class AuditRead(ORMModel):
    id: int
    organization_id: int
    client_id: int
    client_name: str | None = None
    code: str
    title: str
    objective: str | None = None
    scope: str | None = None
    framework: str
    audit_type: str
    lead_auditor_id: int
    lead_auditor_name: str | None = None
    planned_start: date | None = None
    planned_end: date | None = None
    actual_end: date | None = None
    status: str
    opinion: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class AuditCreate(ORMModel):
    client_id: int
    title: str
    objective: str | None = None
    scope: str | None = None
    framework: str
    audit_type: str
    lead_auditor_id: int
    planned_start: date | None = None
    planned_end: date | None = None

    @field_validator("framework")
    @classmethod
    def _valid_framework(cls, value: str) -> str:
        if value not in VALID_FRAMEWORKS:
            raise ValueError(f"framework debe ser uno de {sorted(VALID_FRAMEWORKS)}")
        return value

    @field_validator("audit_type")
    @classmethod
    def _valid_audit_type(cls, value: str) -> str:
        if value not in VALID_AUDIT_TYPES:
            raise ValueError(f"audit_type debe ser uno de {sorted(VALID_AUDIT_TYPES)}")
        return value


class AuditUpdate(ORMModel):
    title: str | None = None
    objective: str | None = None
    scope: str | None = None
    lead_auditor_id: int | None = None
    planned_start: date | None = None
    planned_end: date | None = None
    actual_end: date | None = None
    status: str | None = None
    opinion: str | None = None

    @field_validator("status")
    @classmethod
    def _valid_status(cls, value: str | None) -> str | None:
        if value is not None and value not in VALID_STATUSES:
            raise ValueError(f"status debe ser uno de {sorted(VALID_STATUSES)}")
        return value

    @field_validator("opinion")
    @classmethod
    def _valid_opinion(cls, value: str | None) -> str | None:
        if value is not None and value not in VALID_OPINIONS:
            raise ValueError(f"opinion debe ser uno de {sorted(VALID_OPINIONS)}")
        return value


# --- 26-P2 · programa de trabajo -----------------------------------------

VALID_RESULTS = {"not_tested", "effective", "partially_effective", "ineffective"}


class CobitObjectiveRead(ORMModel):
    code: str
    domain: str
    domain_name: str
    title: str


class ProgramItemCreate(ORMModel):
    objective_code: str
    procedure: str
    assigned_to: int | None = None

    @field_validator("objective_code")
    @classmethod
    def _codigo(cls, value: str) -> str:
        return value.strip().upper()

    @field_validator("procedure")
    @classmethod
    def _procedimiento(cls, value: str) -> str:
        if len(value.strip()) < 10:
            raise ValueError("Describe el procedimiento de prueba (al menos 10 caracteres).")
        return value.strip()


class ProgramItemUpdate(ORMModel):
    procedure: str | None = None
    assigned_to: int | None = None
    result: str | None = None
    maturity_level: int | None = None
    notes: str | None = None

    @field_validator("result")
    @classmethod
    def _resultado(cls, value: str | None) -> str | None:
        if value is not None and value not in VALID_RESULTS:
            raise ValueError(f"result debe ser uno de {sorted(VALID_RESULTS)}")
        return value

    @field_validator("maturity_level")
    @classmethod
    def _madurez(cls, value: int | None) -> int | None:
        if value is not None and not 0 <= value <= 5:
            raise ValueError("maturity_level debe estar entre 0 y 5")
        return value


class ProgramItemRead(ORMModel):
    id: int
    audit_id: int
    objective_code: str
    objective_title: str
    procedure: str
    assigned_to: int | None = None
    assigned_to_name: str | None = None
    result: str
    maturity_level: int | None = None
    notes: str | None = None
    tested_at: datetime | None = None


class ProgramSummary(ORMModel):
    audit_id: int
    total: int
    tested: int
    progress_percentage: float
    by_result: dict[str, int]
    items: list[ProgramItemRead]
