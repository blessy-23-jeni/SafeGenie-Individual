from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

ProposedActionType = Literal[
    "UPDATE_LEAD_STATUS",
    "CREATE_ACTION_ITEM",
    "COMPLETE_ACTION_ITEM",
    "SCHEDULE_FOLLOW_UP",
    "NAVIGATE_MODULE",
    "DRAFT_OUTREACH_EMAIL",
]

FollowUpChannelType = Literal["CALL", "EMAIL", "MEETING", "TASK", "OTHER"]

AllowedLeadStatus = Literal[
    "NEW",
    "CONTACTED",
    "QUALIFIED",
    "PROPOSAL",
    "NEGOTIATION",
    "CONVERTED",
]

ActionPriority = Literal["LOW", "MEDIUM", "HIGH"]

WorkspacePageId = Literal[
    "dashboard",
    "leads",
    "followups",
    "intelligence",
    "conversations",
    "outreach",
    "scoring",
    "prediction",
]

InsightCategory = Literal[
    "lead_attention",
    "pending_followup",
    "overdue_action",
    "sales_performance",
    "pipeline_trend",
    "opportunity",
    "sentiment_alert",
]

InsightSeverity = Literal["high", "medium", "low"]

InsightSourceLabel = Literal[
    "Live CRM Data",
    "Sales Dataset",
    "AI Recommendation",
]


class AgentChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class AgentChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    history: list[AgentChatMessage] = Field(default_factory=list, max_length=12)
    active_page: str | None = Field(default=None, max_length=40)
    selected_company_id: str | None = Field(default=None, max_length=36)

    @field_validator("message")
    @classmethod
    def validate_non_blank_message(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("Please enter a question or instruction for the AI agent.")
        return trimmed

    @field_validator("selected_company_id")
    @classmethod
    def trim_optional_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        trimmed = value.strip()
        return trimmed or None


class AgentProposedAction(BaseModel):
    action_id: str = Field(min_length=1, max_length=64)
    action_type: ProposedActionType
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(min_length=1, max_length=600)
    requires_confirmation: bool = True
    lead_id: str | None = Field(default=None, max_length=36)
    lead_name: str | None = Field(default=None, max_length=200)
    new_status: AllowedLeadStatus | None = None
    conversation_id: str | None = Field(default=None, max_length=36)
    conversation_title: str | None = Field(default=None, max_length=255)
    action_item_id: str | None = Field(default=None, max_length=36)
    action_item_description: str | None = Field(default=None, max_length=600)
    owner: str | None = Field(default=None, max_length=150)
    priority: ActionPriority | None = None
    due_date: date | None = None
    followup_title: str | None = Field(default=None, max_length=160)
    followup_channel: FollowUpChannelType | None = None
    followup_scheduled_at: datetime | None = None
    followup_notes: str | None = Field(default=None, max_length=2000)
    target_page: WorkspacePageId | None = None
    email_purpose: str | None = Field(default=None, max_length=200)
    email_subject: str | None = Field(default=None, max_length=300)
    email_body: str | None = Field(default=None, max_length=6000)
    email_call_to_action: str | None = Field(default=None, max_length=1000)
    email_follow_up_message: str | None = Field(default=None, max_length=3000)


class AgentProactiveInsight(BaseModel):
    id: str
    category: InsightCategory
    severity: InsightSeverity
    title: str
    detail: str
    source_label: InsightSourceLabel
    lead_id: str | None = None
    target_page: WorkspacePageId | None = None


class AgentSuggestedQuestion(BaseModel):
    question: str
    category: str


class AgentProactiveBriefResponse(BaseModel):
    generated_at: datetime
    has_crm_data: bool
    has_sales_dataset: bool
    summary_headline: str
    insights: list[AgentProactiveInsight]
    suggested_questions: list[AgentSuggestedQuestion]
    proposed_actions: list[AgentProposedAction]


class AgentChatGeminiOutput(BaseModel):
    reply: str = Field(min_length=1, max_length=4000)
    factual_highlights: list[str] = Field(default_factory=list, max_length=6)
    recommended_next_steps: list[str] = Field(default_factory=list, max_length=6)
    suggested_questions: list[str] = Field(default_factory=list, max_length=4)
    proposed_actions: list[AgentProposedAction] = Field(default_factory=list, max_length=4)


class AgentChatResponse(BaseModel):
    reply: str
    factual_highlights: list[str]
    recommended_next_steps: list[str]
    suggested_questions: list[str]
    proposed_actions: list[AgentProposedAction]
    generated_at: datetime
    notice: str


class AgentConfirmActionRequest(BaseModel):
    action_type: ProposedActionType
    lead_id: str | None = Field(default=None, max_length=36)
    new_status: AllowedLeadStatus | None = None
    conversation_id: str | None = Field(default=None, max_length=36)
    action_item_id: str | None = Field(default=None, max_length=36)
    action_item_description: str | None = Field(default=None, max_length=600)
    owner: str | None = Field(default=None, max_length=150)
    priority: ActionPriority | None = None
    due_date: date | None = None
    followup_title: str | None = Field(default=None, max_length=160)
    followup_channel: FollowUpChannelType | None = None
    followup_scheduled_at: datetime | None = None
    followup_notes: str | None = Field(default=None, max_length=2000)
    target_page: WorkspacePageId | None = None
    email_purpose: str | None = Field(default=None, max_length=200)
    email_subject: str | None = Field(default=None, max_length=300)
    email_body: str | None = Field(default=None, max_length=6000)
    email_call_to_action: str | None = Field(default=None, max_length=1000)
    email_follow_up_message: str | None = Field(default=None, max_length=3000)


class AgentConfirmActionResponse(BaseModel):
    executed: bool
    action_type: ProposedActionType
    message: str
    target_page: WorkspacePageId | None = None
    updated_lead_id: str | None = None
    created_action_item_id: str | None = None
    updated_action_item_id: str | None = None
    created_draft_id: str | None = None
    created_followup_id: str | None = None
