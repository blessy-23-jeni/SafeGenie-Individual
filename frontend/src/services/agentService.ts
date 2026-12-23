import { apiRequest } from "./leadService";

export type ProposedActionType =
  | "UPDATE_LEAD_STATUS"
  | "CREATE_ACTION_ITEM"
  | "COMPLETE_ACTION_ITEM"
  | "SCHEDULE_FOLLOW_UP"
  | "NAVIGATE_MODULE"
  | "DRAFT_OUTREACH_EMAIL";

export type WorkspacePageId =
  | "dashboard"
  | "leads"
  | "followups"
  | "intelligence"
  | "conversations"
  | "outreach"
  | "scoring"
  | "prediction";

export interface AgentChatMessagePayload {
  role: "user" | "assistant";
  content: string;
}

export interface AgentProposedAction {
  action_id: string;
  action_type: ProposedActionType;
  title: string;
  description: string;
  requires_confirmation: boolean;
  lead_id?: string | null;
  lead_name?: string | null;
  new_status?: string | null;
  conversation_id?: string | null;
  conversation_title?: string | null;
  action_item_id?: string | null;
  action_item_description?: string | null;
  owner?: string | null;
  priority?: "LOW" | "MEDIUM" | "HIGH" | null;
  due_date?: string | null;
  followup_title?: string | null;
  followup_channel?: "CALL" | "EMAIL" | "MEETING" | "TASK" | "OTHER" | null;
  followup_scheduled_at?: string | null;
  followup_notes?: string | null;
  target_page?: WorkspacePageId | null;
  email_purpose?: string | null;
  email_subject?: string | null;
  email_body?: string | null;
  email_call_to_action?: string | null;
  email_follow_up_message?: string | null;
}

export interface AgentProactiveInsight {
  id: string;
  category:
    | "lead_attention"
    | "pending_followup"
    | "overdue_action"
    | "sales_performance"
    | "pipeline_trend"
    | "opportunity"
    | "sentiment_alert";
  severity: "high" | "medium" | "low";
  title: string;
  detail: string;
  source_label: "Live CRM Data" | "Sales Dataset" | "AI Recommendation";
  lead_id?: string | null;
  target_page?: WorkspacePageId | null;
}

export interface AgentSuggestedQuestion {
  question: string;
  category: string;
}

export interface AgentProactiveBrief {
  generated_at: string;
  has_crm_data: boolean;
  has_sales_dataset: boolean;
  summary_headline: string;
  insights: AgentProactiveInsight[];
  suggested_questions: AgentSuggestedQuestion[];
  proposed_actions: AgentProposedAction[];
}

export interface AgentChatResponse {
  reply: string;
  factual_highlights: string[];
  recommended_next_steps: string[];
  suggested_questions: string[];
  proposed_actions: AgentProposedAction[];
  generated_at: string;
  notice: string;
}

export interface AgentConfirmActionRequest {
  action_type: ProposedActionType;
  lead_id?: string | null;
  new_status?: string | null;
  conversation_id?: string | null;
  action_item_id?: string | null;
  action_item_description?: string | null;
  owner?: string | null;
  priority?: "LOW" | "MEDIUM" | "HIGH" | null;
  due_date?: string | null;
  followup_title?: string | null;
  followup_channel?: "CALL" | "EMAIL" | "MEETING" | "TASK" | "OTHER" | null;
  followup_scheduled_at?: string | null;
  followup_notes?: string | null;
  target_page?: WorkspacePageId | null;
  email_purpose?: string | null;
  email_subject?: string | null;
  email_body?: string | null;
  email_call_to_action?: string | null;
  email_follow_up_message?: string | null;
}

export interface AgentConfirmActionResponse {
  executed: boolean;
  action_type: ProposedActionType;
  message: string;
  target_page?: WorkspacePageId | null;
  updated_lead_id?: string | null;
  created_action_item_id?: string | null;
  updated_action_item_id?: string | null;
  created_draft_id?: string | null;
  created_followup_id?: string | null;
}

export function getProactiveBrief(
  selectedCompanyId?: string,
): Promise<AgentProactiveBrief> {
  const params = new URLSearchParams();
  if (selectedCompanyId) {
    params.set("selected_company_id", selectedCompanyId);
  }
  const query = params.toString();
  return apiRequest<AgentProactiveBrief>(
    `/api/ai/agent/proactive-brief${query ? `?${query}` : ""}`,
  );
}

export function sendAgentChat(payload: {
  message: string;
  history: AgentChatMessagePayload[];
  active_page?: string;
  selected_company_id?: string;
}): Promise<AgentChatResponse> {
  return apiRequest<AgentChatResponse>("/api/ai/agent/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
}

export function confirmAgentAction(
  payload: AgentConfirmActionRequest,
): Promise<AgentConfirmActionResponse> {
  return apiRequest<AgentConfirmActionResponse>("/api/ai/agent/confirm-action", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
}
