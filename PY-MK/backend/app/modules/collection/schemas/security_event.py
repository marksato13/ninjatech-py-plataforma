import datetime as dt

from pydantic import BaseModel


class SecurityEventRead(BaseModel):
    id: int
    client_id: int | None
    client_name: str | None
    integration_id: int
    integration_name: str
    device_id: int | None
    device_hostname: str | None
    source_tool: str
    category: str
    severity: str
    source_ip: str | None
    rule_id: str | None
    rule_name: str
    extra: dict[str, object]
    is_simulated: bool
    occurred_at: dt.datetime


class SecurityEventPage(BaseModel):
    items: list[SecurityEventRead]
    total: int


class SecurityEventDay(BaseModel):
    date: dt.date
    count: int


class SecurityEventRule(BaseModel):
    source_tool: str
    rule_id: str | None
    rule_name: str
    count: int


class SecurityEventSummary(BaseModel):
    total: int
    simulated: int
    by_day: list[SecurityEventDay]
    top_rules: list[SecurityEventRule]
