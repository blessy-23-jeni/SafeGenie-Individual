from datetime import datetime

from pydantic import (
    AnyHttpUrl,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_validator,
)


class CompanyFields(BaseModel):
    company_name: str = Field(min_length=1, max_length=255)
    industry: str | None = Field(default=None, max_length=120)
    website: AnyHttpUrl | None = None
    company_size: str | None = Field(default=None, max_length=100)
    location: str | None = Field(default=None, max_length=255)
    description: str | None = Field(default=None, max_length=10000)
    business_needs: str | None = Field(default=None, max_length=5000)
    contact_person: str | None = Field(default=None, max_length=255)
    email: EmailStr | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=50)
    employee_count: int | None = Field(default=None, ge=0, le=100_000_000)
    technologies: str | None = Field(default=None, max_length=5000)
    status: str | None = Field(default="Prospect", max_length=50)

    @field_validator("company_name")
    @classmethod
    def trim_company_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Company name cannot be blank.")
        return value

    @field_validator(
        "industry",
        "company_size",
        "location",
        "description",
        "business_needs",
        "contact_person",
        "phone",
        "technologies",
        "status",
    )
    @classmethod
    def trim_optional_fields(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class CompanyCreate(CompanyFields):
    pass


class CompanyUpdate(BaseModel):
    company_name: str | None = Field(default=None, min_length=1, max_length=255)
    industry: str | None = Field(default=None, max_length=120)
    website: AnyHttpUrl | None = None
    company_size: str | None = Field(default=None, max_length=100)
    location: str | None = Field(default=None, max_length=255)
    description: str | None = Field(default=None, max_length=10000)
    business_needs: str | None = Field(default=None, max_length=5000)
    contact_person: str | None = Field(default=None, max_length=255)
    email: EmailStr | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=50)
    employee_count: int | None = Field(default=None, ge=0, le=100_000_000)
    technologies: str | None = Field(default=None, max_length=5000)
    status: str | None = Field(default=None, max_length=50)

    @field_validator("company_name")
    @classmethod
    def trim_company_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("Company name cannot be blank.")
        return value

    @field_validator(
        "industry",
        "company_size",
        "location",
        "description",
        "business_needs",
        "contact_person",
        "phone",
        "technologies",
        "status",
    )
    @classmethod
    def trim_optional_fields(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class CompanyResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    company_name: str
    industry: str | None
    website: str | None
    company_size: str | None
    location: str | None
    description: str | None
    business_needs: str | None
    contact_person: str | None
    email: str | None
    phone: str | None
    employee_count: int | None
    technologies: str | None
    status: str | None
    hubspot_id: str | None = None
    hubspot_synced_at: datetime | None = None
    created_at: datetime
    lead_count: int = 0


class CompanyImportPreview(BaseModel):
    filename: str
    columns: list[str]
    total_rows: int = Field(ge=0)
    valid_count: int = Field(ge=0)
    failed_count: int = Field(ge=0)
    duplicate_count: int = Field(ge=0)
    skipped_count: int = Field(ge=0)
    sample_rows: list[dict[str, str]]
    issues: list[dict[str, object]]


class CompanyImportResult(BaseModel):
    filename: str
    total_rows: int = Field(ge=0)
    successful_count: int = Field(ge=0)
    updated_count: int = Field(ge=0)
    failed_count: int = Field(ge=0)
    duplicate_count: int = Field(ge=0)
    skipped_count: int = Field(ge=0)
    contacts_created: int = Field(ge=0)
    contacts_updated: int = Field(ge=0)
    issues: list[dict[str, object]]
