
from datetime import datetime
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class LeadCreate(BaseModel):
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)
    email: EmailStr = Field(max_length=255)
    phone: str | None = Field(default=None, max_length=50)
    company_name: str = Field(min_length=1, max_length=255)
    job_title: str | None = Field(default=None, max_length=150)
    status: str = Field(default="NEW", min_length=1, max_length=30)
    deal_value: float | None = Field(default=None, ge=0, le=1_000_000_000)
    notes: str | None = Field(default=None, max_length=10000)

    @field_validator("first_name", "last_name", "company_name", "status")
    @classmethod
    def trim_required_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value

    @field_validator("phone", "job_title", "notes")
    @classmethod
    def trim_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class LeadUpdate(BaseModel):
    first_name: str | None = Field(default=None, min_length=1, max_length=100)
    last_name: str | None = Field(default=None, min_length=1, max_length=100)
    email: EmailStr | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=50)
    company_name: str | None = Field(default=None, min_length=1, max_length=255)
    job_title: str | None = Field(default=None, max_length=150)
    status: str | None = Field(default=None, min_length=1, max_length=30)
    deal_value: float | None = Field(default=None, ge=0, le=1_000_000_000)
    notes: str | None = Field(default=None, max_length=10000)

    @field_validator("first_name", "last_name", "email", "company_name", "status", mode="before")
    @classmethod
    def reject_null_required_fields(cls, value: object) -> object:
        if value is None:
            raise ValueError("This field cannot be null.")
        return value

    @field_validator("first_name", "last_name", "company_name", "status")
    @classmethod
    def trim_required_text(cls, value: str | None) -> str | None:
        if value is None:
            return value
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value

    @field_validator("phone", "job_title", "notes")
    @classmethod
    def trim_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class LeadResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    first_name: str
    last_name: str
    email: str
    phone: str | None = None
    company_name: str
    company_id: str | None = None
    job_title: str | None
    status: str
    deal_value: float | None = None
    notes: str | None
    hubspot_id: str | None = None
    hubspot_synced_at: datetime | None = None
    hubspot_synced: bool | None = None
    hubspot_sync_status: str | None = None
    hubspot_sync_error: str | None = None
    hubspot_sync_warning: str | None = None
    first_response_at: datetime | None = None
    converted_at: datetime | None = None
    created_at: datetime
