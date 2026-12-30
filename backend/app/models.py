from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import uuid4

from pydantic import BaseModel, Field, StringConstraints

NDA = "Mutual Non-Disclosure Agreement"
Text = Annotated[str, StringConstraints(max_length=5000)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=256)]


def uid() -> str:
    return str(uuid4())


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


class Mapping(BaseModel):
    token: str = Field(min_length=1, max_length=128)
    label: Name
    type: Literal["Text", "Long text", "Duration", "Date", "Number"]
    required: bool
    confirmed: bool


class Template(BaseModel):
    id: str
    name: str
    type: str
    paragraphs: list[str]
    fields: list[Mapping]
    size: int


class Finding(BaseModel):
    token: str
    title: str
    category: str
    explanation: str
    rule: str
    recommendation: str
    confidence: Literal["High confidence", "Needs clarification", "Human review required"]
    severity: Literal["Info", "Medium", "High"]
    pending: bool
    suggestion: str | None = None


class Decision(BaseModel):
    token: str
    action: Literal["Accepted", "Edited", "Rejected"]
    text: Text = ""


class Draft(BaseModel):
    id: str = Field(default_factory=uid)
    name: Name
    template: Template
    created: str = Field(default_factory=now)
    updated: str = Field(default_factory=now)
    version: int = 1
    step: int = 0
    agent: int = 0
    inputs: dict[str, str] = Field(default_factory=dict)
    findings: list[Finding] = Field(default_factory=list)
    decisions: dict[str, Decision] = Field(default_factory=dict)
    summaries: list[str] = Field(default_factory=list)
    run: str | None = None
    failure: str | None = None
    document: str | None = None


class Create(BaseModel):
    templateId: str


class Change(BaseModel):
    version: int
    step: int = Field(ge=0, le=4)
    templateId: str
    fields: list[Mapping] = Field(max_length=100)
    name: Name
    inputs: dict[str, Text] = Field(max_length=200)


class Review(BaseModel):
    version: int
    decision: Decision
