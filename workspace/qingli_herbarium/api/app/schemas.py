"""旧台 Pydantic 契约模型（JSON 字段为 camelCase）。"""
from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel

STATUSES = ("pending", "draft", "approved")
EDITABLE_FIELDS = ("family", "genus", "species", "collector", "locality")
FIELD_LIMITS = {"family": 60, "genus": 80, "species": 120, "collector": 80, "locality": 1000}


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class RequestModel(CamelModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


class MeOut(CamelModel):
    id: int
    name: str
    role: str


class SpecimenOut(CamelModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)

    id: int
    accession_no: str
    family: str
    genus: str
    species: str
    collector: str
    locality: str
    collection_date: str
    status: str
    version: int
    updated_at: str
    updated_by: str
    approved_at: str | None = None
    approved_by: str | None = None


class SpecimenListOut(CamelModel):
    items: list[SpecimenOut]
    page: int
    page_size: int
    total: int


class DraftIn(RequestModel):
    family: str
    genus: str
    species: str
    collector: str
    locality: str

    @field_validator("family", "genus", "species", "collector", "locality")
    @classmethod
    def normalize(cls, value: str, info) -> str:
        text = value.strip()
        if not text:
            raise ValueError(f"{info.field_name} 不能为空")
        limit = FIELD_LIMITS[info.field_name]
        if len(text) > limit:
            raise ValueError(f"{info.field_name} 超过 {limit} 字符上限")
        return text


class ApproveIn(RequestModel):
    note: str | None = Field(default=None, max_length=280)

    @field_validator("note")
    @classmethod
    def normalize_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        text = value.strip()
        return text or None


class ApproveReceipt(CamelModel):
    specimen_id: int
    status: str
    version: int
    approved_at: str
    approved_by: str
    note: str | None = None
