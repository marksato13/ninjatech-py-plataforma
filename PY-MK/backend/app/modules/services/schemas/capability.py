from pydantic import BaseModel, ConfigDict, Field

from app.db.models.enums import RoleCode


class MinimumSkillLevel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    minimum_level: int = Field(ge=1, le=5, strict=True)


class ServiceSkillOption(BaseModel):
    id: int
    name: str
    active: bool
    minimum_level: int | None = None


class ServiceProviderOption(BaseModel):
    id: int
    name: str
    role: RoleCode
    active: bool
    linked: bool
    approved_levels: dict[int, int] | None = None


class ServiceCapabilities(BaseModel):
    skills: list[ServiceSkillOption]
    profiles: list[ServiceProviderOption] | None = None


class PersonalRequirement(BaseModel):
    name: str
    minimum_level: int
    approved_level: int | None


class PersonalService(BaseModel):
    id: int
    title: str
    requirements: list[PersonalRequirement] | None
