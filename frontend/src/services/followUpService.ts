import { apiRequest } from "./leadService";

export type FollowUpChannel = "CALL" | "EMAIL" | "MEETING" | "TASK" | "OTHER";
export type FollowUpPriority = "LOW" | "MEDIUM" | "HIGH";
export type FollowUpStatus = "PENDING" | "COMPLETED" | "CANCELLED";
export type FollowUpSource = "manual" | "ai_suggested" | "coactive_agent";
export type FollowUpStateFilter =
  | "all"
  | "pending"
  | "due_today"
  | "upcoming"
  | "overdue"
  | "completed"
  | "cancelled";

export interface FollowUpItem {
  id: string;
  lead_id: string;
  lead_name: string;
  lead_email: string;
  lead_status: string;
  company_id: string | null;
  company_name: string;
  title: string;
  channel: FollowUpChannel;
  priority: FollowUpPriority;
  notes: string | null;
  scheduled_at: string;
  status: FollowUpStatus;
  is_overdue: boolean;
  is_due_today: boolean;
  completed_at: string | null;
  completion_notes: string | null;
  reminder_notified_at: string | null;
  source: FollowUpSource | string;
  created_at: string;
  updated_at: string;
}

export interface FollowUpSummaryCounts {
  total_count: number;
  pending_count: number;
  due_today_count: number;
  overdue_count: number;
  completed_count: number;
  cancelled_count: number;
}

export interface FollowUpListResponse {
  summary: FollowUpSummaryCounts;
  items: FollowUpItem[];
}

export interface FollowUpSuggestion {
  lead_id: string;
  lead_name: string;
  lead_status: string;
  lead_score: number;
  suggested_at: string;
  suggested_title: string;
  suggested_channel: FollowUpChannel;
  suggested_priority: FollowUpPriority;
  reason: string;
  last_activity_at: string | null;
  existing_pending_count: number;
}

export interface FollowUpCreatePayload {
  lead_id: string;
  title: string;
  channel: FollowUpChannel;
  priority: FollowUpPriority;
  scheduled_at: string;
  notes?: string | null;
  source?: FollowUpSource;
}

export interface FollowUpUpdatePayload {
  title?: string;
  channel?: FollowUpChannel;
  priority?: FollowUpPriority;
  scheduled_at?: string;
  notes?: string | null;
  status?: FollowUpStatus;
  completion_notes?: string | null;
}

export function localIsoDate(value: Date = new Date()): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function toDateTimeLocalInputValue(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export async function getFollowUps(params?: {
  state?: FollowUpStateFilter;
  lead_id?: string;
  company_id?: string;
  start_date?: string;
  end_date?: string;
  local_date?: string;
}): Promise<FollowUpListResponse> {
  const query = new URLSearchParams();
  if (params?.state) query.set("state", params.state);
  if (params?.lead_id) query.set("lead_id", params.lead_id);
  if (params?.company_id) query.set("company_id", params.company_id);
  if (params?.start_date) query.set("start_date", params.start_date);
  if (params?.end_date) query.set("end_date", params.end_date);
  query.set("local_date", params?.local_date ?? localIsoDate());
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return apiRequest<FollowUpListResponse>(`/api/follow-ups/${suffix}`);
}

export async function createFollowUp(
  payload: FollowUpCreatePayload,
): Promise<FollowUpItem> {
  return apiRequest<FollowUpItem>("/api/follow-ups/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function getFollowUpSuggestion(
  leadId: string,
): Promise<FollowUpSuggestion> {
  return apiRequest<FollowUpSuggestion>(
    `/api/follow-ups/suggestions/${encodeURIComponent(leadId)}`,
  );
}

export async function getLeadFollowUps(
  leadId: string,
  localDate: string = localIsoDate(),
): Promise<FollowUpListResponse> {
  return apiRequest<FollowUpListResponse>(
    `/api/follow-ups/lead/${encodeURIComponent(leadId)}?local_date=${encodeURIComponent(localDate)}`,
  );
}

export async function updateFollowUp(
  followupId: string,
  payload: FollowUpUpdatePayload,
): Promise<FollowUpItem> {
  return apiRequest<FollowUpItem>(
    `/api/follow-ups/${encodeURIComponent(followupId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteFollowUp(followupId: string): Promise<void> {
  await apiRequest<{ message: string }>(
    `/api/follow-ups/${encodeURIComponent(followupId)}`,
    { method: "DELETE" },
  );
}
