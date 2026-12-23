import { apiRequest } from "./leadService";

export interface CompanyProfile {
  company_name: string;
  industry?: string | null;
  website?: string;
  company_size?: string | null;
  employee_count?: number | null;
  location?: string | null;
  description?: string;
  business_needs?: string | null;
  contact_person?: string | null;
  email?: string | null;
  phone?: string | null;
  technologies?: string | null;
  status?: string | null;
}

export interface CompanyAnalysisContent {
  overview: string;
  industry_analysis: string;
  potential_business_needs: string[];
  possible_customer_challenges: string[];
  potential_sales_opportunities: string[];
  recommended_next_actions: string[];
  suggested_sales_approach: string;
}

export interface CompanyAnalysisResponse {
  artifact_id: string;
  profile: CompanyProfile;
  analysis: CompanyAnalysisContent;
  generated_at: string;
  notice: string;
}

export interface LeadInsightContent {
  summary: string;
  potential_business_needs: string[];
  qualification_insights: string[];
  potential_sales_opportunities: string[];
  possible_challenges: string[];
  suggested_approach: string;
  recommended_next_action: string;
}

export interface LeadInsightResponse {
  artifact_id: string;
  lead_id: string;
  insight: LeadInsightContent;
  generated_at: string;
  notice: string;
}

export interface LeadInsightHistoryItem {
  artifact_id: string;
  insight: LeadInsightContent;
  generated_at: string;
}

export interface LeadScoreFactor {
  name: string;
  score: number;
  max_score: number;
  explanation: string;
}

export interface LeadScoreContent {
  score: number;
  category: "Hot" | "Warm" | "Cold";
  explanation: string;
  factors: LeadScoreFactor[];
  strengths: string[];
  missing_information: string[];
  recommended_next_action: string;
  score_note: string;
}

export interface LeadScoreResponse {
  artifact_id: string;
  lead_id: string;
  result: LeadScoreContent;
  generated_at: string;
  method: string;
}

export interface EmailDraftContent {
  subject: string;
  body: string;
  call_to_action: string;
  follow_up_message: string;
}

export interface EmailDraftResponse {
  draft_id: string;
  lead_id: string;
  email: EmailDraftContent;
  generated_at: string;
  notice: string;
}

export interface OutreachRecommendationContent {
  recommended_channel: "Email" | "Phone" | "LinkedIn" | "Other";
  suggested_approach: string;
  personalized_message_strategy: string;
  recommended_next_action: string;
  engagement_improvement_suggestions: string[];
}

export interface OutreachRecommendationResponse {
  artifact_id: string;
  lead_id: string;
  recommendation: OutreachRecommendationContent;
  generated_at: string;
  notice: string;
}

export interface AISummary {
  total_leads: number;
  qualified_leads: number;
  company_analyses: number;
  lead_insights: number;
  email_drafts: number;
  lead_scores: number;
  outreach_recommendations: number;
}

function postJson<T>(path: string, value: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  });
}

export function getAISummary(): Promise<AISummary> {
  return apiRequest<AISummary>("/api/ai/summary");
}

export function analyzeCompany(
  profile: CompanyProfile,
): Promise<CompanyAnalysisResponse> {
  return postJson<CompanyAnalysisResponse>(
    "/api/ai/companies/analyze",
    profile,
  );
}

export function analyzeSavedCompany(
  companyId: string,
): Promise<CompanyAnalysisResponse> {
  return apiRequest<CompanyAnalysisResponse>(
    `/api/ai/companies/${encodeURIComponent(companyId)}/analyze`,
    { method: "POST" },
  );
}

export function generateLeadInsight(
  leadId: string,
  additionalContext: string,
): Promise<LeadInsightResponse> {
  return postJson<LeadInsightResponse>(
    `/api/ai/leads/${encodeURIComponent(leadId)}/insights`,
    { additional_context: additionalContext || null },
  );
}

export function getLeadInsights(
  leadId: string,
): Promise<LeadInsightHistoryItem[]> {
  return apiRequest<LeadInsightHistoryItem[]>(
    `/api/ai/leads/${encodeURIComponent(leadId)}/insights`,
  );
}

export function scoreLead(
  leadId: string,
  context: {
    industry?: string;
    company_website?: string;
    company_description?: string;
    engagement_context?: string;
  },
): Promise<LeadScoreResponse> {
  return postJson<LeadScoreResponse>(
    `/api/ai/leads/${encodeURIComponent(leadId)}/score`,
    context,
  );
}

export function generateOutreachRecommendations(
  leadId: string,
  context: { industry?: string; engagement_context?: string },
): Promise<OutreachRecommendationResponse> {
  return postJson<OutreachRecommendationResponse>(
    `/api/ai/leads/${encodeURIComponent(leadId)}/recommendations`,
    context,
  );
}

export function generateEmailDraft(input: {
  lead_id: string;
  company_id?: string;
  industry?: string;
  purpose: string;
  additional_context?: string;
}): Promise<EmailDraftResponse> {
  return postJson<EmailDraftResponse>("/api/ai/outreach/emails", input);
}

export function getEmailHistory(leadId: string): Promise<EmailDraftResponse[]> {
  return apiRequest<EmailDraftResponse[]>(
    `/api/ai/outreach/emails?lead_id=${encodeURIComponent(leadId)}`,
  );
}

export function updateEmailDraft(
  draftId: string,
  email: EmailDraftContent,
): Promise<EmailDraftResponse> {
  return apiRequest<EmailDraftResponse>(
    `/api/ai/outreach/emails/${encodeURIComponent(draftId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(email),
    },
  );
}
