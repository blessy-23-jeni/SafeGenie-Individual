from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

FollowUpChannel = Literal["CALL", "EMAIL", "MEETING", "TASK", "OTHER"]
FollowUpPriority = Literal["LOW", "MEDIUM", "HIGH"]
FollowUpStatus = Literal["PENDING", "COMPLETED", "CANCELLED"]
FollowUpSource = Literal["manual", "ai_suggested", "coactive_agent"]
FollowUpStateFilter = Literal[
    "all",
    "pending",
    "due_today",
    "upcoming",
    "overdue",
    "completed",
    "cancelled",
]


class FollowUpCreate(BaseModel):
    lead_id: str = Field(min_length=1, max_length=36)
    title: str = Field(min_length=2, max_length=160)
    channel: FollowUpChannel = "CALL"
    priority: FollowUpPriority = "MEDIUM"
    scheduled_at: datetime
    notes: str | None = Field(default=None, max_length=4000)
    source: FollowUpSource = "manual"

    @field_validator("lead_id", "title")
    @classmethod
    def trim_required(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("This field cannot be blank.")
        return trimmed

    @field_validator("notes")
    @classmethod
    def trim_notes(cls, value: str | None) -> str | None:
        if value is None:
            return None
        trimmed = value.strip()
        return trimmed or None


class FollowUpUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=160)
    channel: FollowUpChannel | None = None
    priority: FollowUpPriority | None = None
    scheduled_at: datetime | None = None
    notes: str | None = Field(default=None, max_length=4000)
    status: FollowUpStatus | None = None
    completion_notes: str | None = Field(default=None, max_length=4000)

    @field_validator("title", "channel", "priority", "scheduled_at", "status", mode="before")
    @classmethod
    def reject_explicit_null_required(cls, value: object) -> object:
        if value is None:
            raise ValueError("This field cannot be null.")
        return value

    @field_validator("title")
    @classmethod
    def trim_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        trimmed = value.strip()
        if len(trimmed) < 2:
            raise ValueError("Title must be at least 2 characters.")
        return trimmed

    @field_validator("notes", "completion_notes")
    @classmethod
    def trim_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        trimmed = value.strip()
        return trimmed or None


class FollowUpItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    lead_id: str
    lead_name: str
    lead_email: str
    lead_status: str
    company_id: str | None = None
    company_name: str
    title: str
    channel: str
    priority: str
    notes: str | None = None
    scheduled_at: datetime
    status: str
    is_overdue: bool
    is_due_today: bool
    completed_at: datetime | None = None
    completion_notes: str | None = None
    reminder_notified_at: datetime | None = None
    source: str
    created_at: datetime
    updated_at: datetime


class FollowUpSummaryCounts(BaseModel):
    total_count: int = Field(ge=0)
    pending_count: int = Field(ge=0)
    due_today_count: int = Field(ge=0)
    overdue_count: int = Field(ge=0)
    completed_count: int = Field(ge=0)
    cancelled_count: int = Field(ge=0)


class FollowUpListResponse(BaseModel):
    summary: FollowUpSummaryCounts
    items: list[FollowUpItemResponse]


class FollowUpSuggestionResponse(BaseModel):
    lead_id: str
    lead_name: str
    lead_status: str
    lead_score: int = Field(ge=0, le=100)
    suggested_at: datetime
    suggested_title: str
    suggested_channel: FollowUpChannel
    suggested_priority: FollowUpPriority
    reason: str
    last_activity_at: datetime | None = None
    existing_pending_count: int = Field(ge=0)
