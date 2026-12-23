from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class HubSpotStatusResponse(BaseModel):
    configured: bool
    connected: bool
    portal_id: int | str | None = None
    account_type: str | None = None
    ui_domain: str | None = None
    scopes_verified: dict[str, bool] = Field(default_factory=dict)
    message: str


class HubSpotSyncIssue(BaseModel):
    object_type: Literal["company", "contact", "meeting", "call", "note"]
    hubspot_id: str | None = None
    identifier: str | None = None
    kind: Literal["skipped", "duplicate", "invalid", "error"]
    reason: str


class HubSpotPullSyncResult(BaseModel):
    companies_fetched: int = Field(ge=0)
    companies_created: int = Field(ge=0)
    companies_updated: int = Field(ge=0)
    companies_unchanged: int = Field(default=0, ge=0)
    companies_skipped: int = Field(ge=0)
    contacts_fetched: int = Field(ge=0)
    leads_created: int = Field(ge=0)
    leads_updated: int = Field(ge=0)
    leads_unchanged: int = Field(default=0, ge=0)
    leads_skipped: int = Field(ge=0)
    duplicate_count: int = Field(ge=0)
    issues: list[HubSpotSyncIssue] = Field(default_factory=list)
    synced_at: datetime


class HubSpotEngagementPullResult(BaseModel):
    meetings_fetched: int = Field(ge=0)
    calls_fetched: int = Field(ge=0)
    notes_fetched: int = Field(ge=0)
    conversations_created: int = Field(ge=0)
    conversations_updated: int = Field(ge=0)
    conversations_unchanged: int = Field(ge=0)
    conversations_skipped: int = Field(ge=0)
    issues: list[HubSpotSyncIssue] = Field(default_factory=list)
    synced_at: datetime
