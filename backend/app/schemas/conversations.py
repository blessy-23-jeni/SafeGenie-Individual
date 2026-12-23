from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

ConversationSourceType = Literal[
    "manual",
    "hubspot_meeting",
    "hubspot_call",
    "hubspot_note",
]
AttachmentCategory = Literal["audio", "video", "image", "document"]
AttachmentProcessingStatus = Literal["UPLOADED", "PROCESSING", "COMPLETED", "FAILED"]
ActionItemStatus = Literal["OPEN", "IN_PROGRESS", "COMPLETED"]
ActionItemPriority = Literal["LOW", "MEDIUM", "HIGH"]
SentimentLevel = Literal["Positive", "Neutral", "Cautious", "Negative"]
EngagementLevel = Literal["High", "Medium", "Low"]

VALID_ACTION_ITEM_STATUSES: tuple[str, ...] = ("OPEN", "IN_PROGRESS", "COMPLETED")
VALID_ACTION_ITEM_PRIORITIES: tuple[str, ...] = ("LOW", "MEDIUM", "HIGH")


class ConversationAnalyzeRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    transcript_text: str = Field(min_length=10, max_length=50000)
    source_type: ConversationSourceType = "manual"
    lead_id: str | None = Field(default=None, max_length=36)
    company_id: str | None = Field(default=None, max_length=36)
    meeting_date: datetime | None = None
    attachment_ids: list[str] = Field(default_factory=list, max_length=10)

    @field_validator("attachment_ids")
    @classmethod
    def normalize_attachment_ids(cls, value: list[str]) -> list[str]:
        deduped: list[str] = []
        seen: set[str] = set()
        for item in value:
            cleaned = (item or "").strip()
            if cleaned and cleaned not in seen:
                if len(cleaned) > 36:
                    raise ValueError("Invalid attachment ID.")
                seen.add(cleaned)
                deduped.append(cleaned)
        return deduped

    @field_validator("title", "transcript_text")
    @classmethod
    def trim_required_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value

    @field_validator("lead_id", "company_id")
    @classmethod
    def trim_optional_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class ExtractedActionItem(BaseModel):
    description: str = Field(min_length=1, max_length=600)
    owner: str | None = Field(default=None, max_length=150)
    priority: ActionItemPriority = "MEDIUM"
    suggested_due_date: date | None = None


class MeetingSummaryContent(BaseModel):
    executive_summary: str = Field(min_length=1, max_length=2000)
    key_points: list[str] = Field(min_length=1, max_length=8)
    decisions_made: list[str] = Field(default_factory=list, max_length=6)
    participant_takeaways: list[str] = Field(default_factory=list, max_length=6)


class ConversationIntelligenceContent(BaseModel):
    overall_sentiment: SentimentLevel
    sentiment_confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    sentiment_explanation: str | None = Field(default=None, max_length=800)
    sentiment_evidence: list[str] = Field(default_factory=list, max_length=5)
    engagement_level: EngagementLevel
    interest_level: EngagementLevel | None = None
    interest_explanation: str | None = Field(default=None, max_length=600)
    key_topics: list[str] = Field(min_length=1, max_length=8)
    buying_signals: list[str] = Field(default_factory=list, max_length=6)
    hesitation_indicators: list[str] = Field(default_factory=list, max_length=6)
    objections_or_risks: list[str] = Field(default_factory=list, max_length=6)
    pain_points: list[str] = Field(default_factory=list, max_length=6)
    satisfaction_indicators: list[str] = Field(default_factory=list, max_length=6)
    concerns_and_expectations: list[str] = Field(default_factory=list, max_length=6)
    recommended_next_steps: list[str] = Field(min_length=1, max_length=6)


class ConversationAnalysisOutput(BaseModel):
    summary: MeetingSummaryContent
    intelligence: ConversationIntelligenceContent
    action_items: list[ExtractedActionItem] = Field(default_factory=list, max_length=12)


class ActionItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    conversation_id: str
    lead_id: str | None = None
    description: str
    owner: str | None = None
    priority: ActionItemPriority
    due_date: date | None = None
    status: ActionItemStatus
    hubspot_task_id: str | None = None
    created_at: datetime


class ActionItemUpdateRequest(BaseModel):
    description: str | None = Field(default=None, min_length=1, max_length=600)
    owner: str | None = Field(default=None, max_length=150)
    priority: ActionItemPriority | None = None
    due_date: date | None = None
    status: ActionItemStatus | None = None

    @field_validator("description", "priority", "status", mode="before")
    @classmethod
    def reject_null_required_fields(cls, value: object) -> object:
        if value is None:
            raise ValueError("This field cannot be null.")
        return value

    @field_validator("description")
    @classmethod
    def trim_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("Description cannot be blank.")
        return value

    @field_validator("owner")
    @classmethod
    def trim_owner(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class ConversationAttachmentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    conversation_id: str | None = None
    category: AttachmentCategory
    original_filename: str
    mime_type: str
    size_bytes: int
    extracted_text: str | None = None
    processing_status: AttachmentProcessingStatus
    processing_error: str | None = None
    created_at: datetime


class ConversationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    lead_id: str | None = None
    company_id: str | None = None
    title: str
    source_type: str
    hubspot_engagement_id: str | None = None
    transcript_text: str
    meeting_date: datetime | None = None
    summary: MeetingSummaryContent | None = None
    intelligence: ConversationIntelligenceContent | None = None
    action_items: list[ActionItemResponse] = Field(default_factory=list)
    attachments: list[ConversationAttachmentResponse] = Field(default_factory=list)
    created_at: datetime


SentimentTrendDirection = Literal[
    "improving",
    "declining",
    "stable",
    "insufficient_data",
]


class SentimentDistributionSummary(BaseModel):
    total_conversations: int
    analyzed_conversations: int
    positive_count: int
    neutral_count: int
    cautious_count: int
    negative_count: int
    high_interest_count: int
    medium_interest_count: int
    low_interest_count: int
    average_confidence: float | None = None
    improving_groups: int
    declining_groups: int
    stable_groups: int


class SentimentTrendPoint(BaseModel):
    conversation_id: str
    title: str
    source_type: str
    timestamp: datetime
    sentiment: SentimentLevel
    polarity_score: float
    sentiment_confidence: float | None = None
    interest_level: EngagementLevel | None = None
    engagement_level: EngagementLevel | None = None


class CustomerSentimentTrendGroup(BaseModel):
    entity_type: Literal["lead", "company"]
    entity_id: str
    entity_name: str
    subtitle: str | None = None
    analyzed_count: int
    latest_sentiment: SentimentLevel
    latest_interest_level: EngagementLevel | None = None
    latest_confidence: float | None = None
    trend_direction: SentimentTrendDirection
    polarity_delta: float | None = None
    points: list[SentimentTrendPoint] = Field(default_factory=list)


class SentimentAnalyticsResponse(BaseModel):
    scope: Literal["lead", "company"]
    summary: SentimentDistributionSummary
    trends: list[CustomerSentimentTrendGroup] = Field(default_factory=list)
    notice: str
