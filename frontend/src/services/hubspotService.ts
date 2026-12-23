import { apiRequest } from "./leadService";

export interface HubSpotStatus {
  configured: boolean;
  connected: boolean;
  portal_id: number | string | null;
  account_type: string | null;
  ui_domain: string | null;
  scopes_verified: Record<string, boolean>;
  message: string;
}

export interface HubSpotSyncIssue {
  object_type: "company" | "contact" | "meeting" | "call" | "note";
  hubspot_id: string | null;
  identifier: string | null;
  kind: "skipped" | "duplicate" | "invalid" | "error";
  reason: string;
}

export interface HubSpotPullSyncResult {
  companies_fetched: number;
  companies_created: number;
  companies_updated: number;
  companies_unchanged: number;
  companies_skipped: number;
  contacts_fetched: number;
  leads_created: number;
  leads_updated: number;
  leads_unchanged: number;
  leads_skipped: number;
  duplicate_count: number;
  issues: HubSpotSyncIssue[];
  synced_at: string;
}

export interface HubSpotEngagementPullResult {
  meetings_fetched: number;
  calls_fetched: number;
  notes_fetched: number;
  conversations_created: number;
  conversations_updated: number;
  conversations_unchanged: number;
  conversations_skipped: number;
  issues: HubSpotSyncIssue[];
  synced_at: string;
}

export function getHubSpotStatus(): Promise<HubSpotStatus> {
  return apiRequest<HubSpotStatus>("/api/hubspot/status");
}

export function pullHubSpotContactsAndCompanies(): Promise<HubSpotPullSyncResult> {
  return apiRequest<HubSpotPullSyncResult>("/api/hubspot/sync/pull", {
    method: "POST",
  });
}

export function pullHubSpotEngagements(): Promise<HubSpotEngagementPullResult> {
  return apiRequest<HubSpotEngagementPullResult>(
    "/api/hubspot/engagements/pull",
    { method: "POST" },
  );
}
