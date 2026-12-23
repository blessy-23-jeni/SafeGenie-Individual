from datetime import datetime
from typing import Literal

from pydantic import AnyHttpUrl, BaseModel, Field, field_validator, model_validator


class CompanyProfile(BaseModel):
    company_name: str = Field(min_length=1, max_length=255)
    industry: str | None = Field(default=None, max_length=120)
    website: AnyHttpUrl | None = None
    company_size: str | None = Field(default=None, max_length=100)
    employee_count: int | None = Field(default=None, ge=0, le=100_000_000)
    location: str | None = Field(default=None, max_length=255)
    description: str | None = Field(default=None, max_length=10000)
    business_needs: str | None = Field(default=None, max_length=5000)
    contact_person: str | None = Field(default=None, max_length=255)
    email: str | None = Field(default=None, max_length=320)
    phone: str | None = Field(default=None, max_length=50)
    technologies: str | None = Field(default=None, max_length=5000)
    status: str | None = Field(default=None, max_length=50)

    @field_validator("company_name")
    @classmethod
    def trim_required_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value

    @field_validator(
        "industry",
        "company_size",
        "location",
        "description",
        "business_needs",
        "contact_person",
        "email",
        "phone",
        "technologies",
        "status",
    )
    @classmethod
    def trim_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class CompanyAnalysisRequest(CompanyProfile):
    pass


class CompanyAnalysisContent(BaseModel):
    overview: str = Field(min_length=1, max_length=1500)
    industry_analysis: str = Field(min_length=1, max_length=1500)
    potential_business_needs: list[str] = Field(min_length=1, max_length=6)
    possible_customer_challenges: list[str] = Field(min_length=1, max_length=6)
    potential_sales_opportunities: list[str] = Field(min_length=1, max_length=6)
    recommended_next_actions: list[str] = Field(min_length=1, max_length=6)
    suggested_sales_approach: str = Field(min_length=1, max_length=1500)


class CompanyAnalysisResponse(BaseModel):
    artifact_id: str
    profile: CompanyProfile
    analysis: CompanyAnalysisContent
    generated_at: datetime
    notice: str


class LeadInsightRequest(BaseModel):
    additional_context: str | None = Field(default=None, max_length=3000)


class LeadInsightContent(BaseModel):
    summary: str = Field(min_length=1, max_length=1200)
    potential_business_needs: list[str] = Field(min_length=1, max_length=6)
    qualification_insights: list[str] = Field(min_length=1, max_length=6)
    potential_sales_opportunities: list[str] = Field(min_length=1, max_length=6)
    possible_challenges: list[str] = Field(min_length=1, max_length=6)
    suggested_approach: str = Field(min_length=1, max_length=1200)
    recommended_next_action: str = Field(min_length=1, max_length=600)

    @model_validator(mode="before")
    @classmethod
    def preserve_legacy_history(cls, value: object) -> object:
        if (
            isinstance(value, dict)
            and "potential_sales_opportunities" not in value
            and value.get("potential_business_needs")
        ):
            return {
                **value,
                "potential_sales_opportunities": value["potential_business_needs"],
            }
        return value


class LeadInsightResponse(BaseModel):
    artifact_id: str
    lead_id: str
    insight: LeadInsightContent
    generated_at: datetime
    notice: str


class LeadInsightHistoryItem(BaseModel):
    artifact_id: str
    insight: LeadInsightContent
    generated_at: datetime


class EmailGenerationRequest(BaseModel):
    lead_id: str = Field(min_length=1, max_length=36)
    company_id: str | None = Field(default=None, max_length=36)
    industry: str | None = Field(default=None, max_length=120)
    purpose: str = Field(min_length=1, max_length=200)
    additional_context: str | None = Field(default=None, max_length=3000)

    @field_validator("purpose")
    @classmethod
    def trim_required_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value

    @field_validator("industry")
    @classmethod
    def trim_optional_industry(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class EmailDraftContent(BaseModel):
    subject: str = Field(min_length=1, max_length=300)
    body: str = Field(min_length=1, max_length=6000)
    call_to_action: str = Field(min_length=1, max_length=1000)
    follow_up_message: str = Field(min_length=1, max_length=3000)


class EmailDraftUpdate(EmailDraftContent):
    pass


class EmailDraftResponse(BaseModel):
    draft_id: str
    lead_id: str
    email: EmailDraftContent
    generated_at: datetime
    notice: str


class LeadScoringRequest(BaseModel):
    industry: str | None = Field(default=None, max_length=120)
    company_website: AnyHttpUrl | None = None
    company_description: str | None = Field(default=None, max_length=10000)
    company_employee_count: int | None = Field(default=None, ge=0, le=100_000_000)
    company_technologies: str | None = Field(default=None, max_length=5000)
    company_status: str | None = Field(default=None, max_length=50)
    company_business_needs: str | None = Field(default=None, max_length=5000)
    engagement_context: str | None = Field(default=None, max_length=3000)

    @field_validator(
        "industry",
        "company_description",
        "company_technologies",
        "company_status",
        "company_business_needs",
        "engagement_context",
    )
    @classmethod
    def trim_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class LeadScoreFactor(BaseModel):
    name: str
    score: int = Field(ge=0)
    max_score: int = Field(gt=0)
    explanation: str


class LeadScoreContent(BaseModel):
    score: int = Field(ge=0, le=100)
    category: Literal["Hot", "Warm", "Cold"]
    explanation: str
    factors: list[LeadScoreFactor]
    strengths: list[str]
    missing_information: list[str]
    recommended_next_action: str
    score_note: str


class LeadScoreResponse(BaseModel):
    artifact_id: str
    lead_id: str
    result: LeadScoreContent
    generated_at: datetime
    method: str


class OutreachRecommendationRequest(BaseModel):
    industry: str | None = Field(default=None, max_length=120)
    engagement_context: str | None = Field(default=None, max_length=3000)

    @field_validator("industry", "engagement_context")
    @classmethod
    def trim_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class OutreachRecommendationContent(BaseModel):
    recommended_channel: Literal["Email", "Phone", "LinkedIn", "Other"]
    suggested_approach: str = Field(min_length=1, max_length=1200)
    personalized_message_strategy: str = Field(min_length=1, max_length=1200)
    recommended_next_action: str = Field(min_length=1, max_length=600)
    engagement_improvement_suggestions: list[str] = Field(
        min_length=1,
        max_length=6,
    )


class OutreachRecommendationResponse(BaseModel):
    artifact_id: str
    lead_id: str
    recommendation: OutreachRecommendationContent
    generated_at: datetime
    notice: str


class AISummaryResponse(BaseModel):
    total_leads: int = Field(ge=0)
    qualified_leads: int = Field(ge=0)
    company_analyses: int = Field(ge=0)
    lead_insights: int = Field(ge=0)
    email_drafts: int = Field(ge=0)
    lead_scores: int = Field(ge=0)
    outreach_recommendations: int = Field(ge=0)
