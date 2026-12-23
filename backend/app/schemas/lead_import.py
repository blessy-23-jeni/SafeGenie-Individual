from typing import Literal

from pydantic import BaseModel, Field


class LeadImportSampleRow(BaseModel):
    row_number: int = Field(ge=1)
    values: dict[str, str]


class LeadImportIssue(BaseModel):
    row_number: int = Field(ge=1)
    email: str | None = None
    kind: Literal["invalid", "duplicate"]
    reasons: list[str]


class LeadImportPreview(BaseModel):
    filename: str
    sheet_name: str | None = None
    columns: list[str]
    mapping: dict[str, str]
    total_rows: int = Field(ge=0)
    valid_count: int = Field(ge=0)
    failed_count: int = Field(ge=0)
    duplicate_count: int = Field(ge=0)
    company_count: int = Field(ge=0, default=0)
    ignored_blank_rows: int = Field(ge=0)
    sample_rows: list[LeadImportSampleRow]
    issues: list[LeadImportIssue]


class LeadImportResult(BaseModel):
    filename: str
    total_rows: int = Field(ge=0)
    successful_count: int = Field(ge=0)
    failed_count: int = Field(ge=0)
    duplicate_count: int = Field(ge=0)
    company_count: int = Field(ge=0, default=0)
    companies_created: int = Field(ge=0, default=0)
    ignored_blank_rows: int = Field(ge=0)
    issues: list[LeadImportIssue]
