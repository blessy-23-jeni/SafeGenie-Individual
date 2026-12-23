from datetime import datetime
from pydantic import BaseModel, Field


class DashboardStatusCount(BaseModel):
    status: str
    count: int = Field(ge=0)


class DashboardScoreBand(BaseModel):
    band: str
    count: int = Field(ge=0)


class DashboardCompanyLeadCount(BaseModel):
    company_id: str | None
    company_name: str
    count: int = Field(ge=0)


class DashboardLeadTrend(BaseModel):
    date: str
    count: int = Field(ge=0)


class DashboardCompanyPerformance(BaseModel):
    company_id: str | None
    company_name: str
    total_leads: int = Field(ge=0)
    qualified_leads: int = Field(ge=0)
    converted_leads: int = Field(ge=0)
    average_score: float | None = None


class DashboardPipelineStage(BaseModel):
    stage: str
    count: int = Field(ge=0)
    supported: bool
    source_status: str | None = None


class DashboardFollowUpRecommendation(BaseModel):
    artifact_id: str
    lead_id: str
    lead_name: str
    lead_email: str
    company_name: str
    lead_status: str
    priority: str
    lead_score: int = Field(ge=0, le=100)
    recommended_channel: str
    recommended_next_action: str
    suggested_approach: str
    generated_at: datetime


class DashboardResponse(BaseModel):
    start_date: str | None = None
    end_date: str | None = None
    total_companies: int = Field(ge=0)
    total_leads: int = Field(ge=0)
    qualified_leads: int = Field(ge=0)
    converted_leads: int = Field(ge=0, default=0)
    conversion_rate: float | None = None
    pipeline_value: float | None = None
    pipeline_value_note: str
    average_response_time_hours: float | None = None
    average_response_time_note: str
    average_sales_cycle_days: float | None = None
    average_sales_cycle_note: str
    average_lead_score: float | None = None
    emails_generated: int = Field(ge=0)
    status_distribution: list[DashboardStatusCount]
    score_distribution: list[DashboardScoreBand]
    leads_by_company: list[DashboardCompanyLeadCount]
    lead_creation_trends: list[DashboardLeadTrend]
    company_performance: list[DashboardCompanyPerformance]
    sales_pipeline: list[DashboardPipelineStage]
    pipeline_unmapped_contacted: int = Field(ge=0, default=0)
    pipeline_note: str | None = None
    followup_recommendations: list[DashboardFollowUpRecommendation]
