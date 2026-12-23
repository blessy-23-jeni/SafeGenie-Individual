import { apiRequest } from "./leadService";

export interface Company {
  id: string;
  company_name: string;
  industry: string | null;
  website: string | null;
  company_size: string | null;
  location: string | null;
  description: string | null;
  business_needs: string | null;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  employee_count: number | null;
  technologies: string | null;
  status: string | null;
  created_at: string;
  lead_count: number;
}

export interface DashboardPipelineStage {
  stage: string;
  count: number;
  supported: boolean;
  source_status: string | null;
}

export interface DashboardFollowUpRecommendation {
  artifact_id: string;
  lead_id: string;
  lead_name: string;
  lead_email: string;
  company_name: string;
  lead_status: string;
  priority: "High" | "Medium" | "Low" | string;
  lead_score: number;
  recommended_channel: string;
  recommended_next_action: string;
  suggested_approach: string;
  generated_at: string;
}

export interface DashboardData {
  start_date: string | null;
  end_date: string | null;
  total_companies: number;
  total_leads: number;
  qualified_leads: number;
  converted_leads: number;
  conversion_rate: number | null;
  pipeline_value: number | null;
  pipeline_value_note: string;
  average_response_time_hours: number | null;
  average_response_time_note: string;
  average_sales_cycle_days: number | null;
  average_sales_cycle_note: string;
  average_lead_score: number | null;
  emails_generated: number;
  status_distribution: { status: string; count: number }[];
  score_distribution: { band: string; count: number }[];
  leads_by_company: {
    company_id: string | null;
    company_name: string;
    count: number;
  }[];
  lead_creation_trends: { date: string; count: number }[];
  company_performance: {
    company_id: string | null;
    company_name: string;
    total_leads: number;
    qualified_leads: number;
    converted_leads: number;
    average_score: number | null;
  }[];
  sales_pipeline: DashboardPipelineStage[];
  pipeline_unmapped_contacted: number;
  pipeline_note: string | null;
  followup_recommendations: DashboardFollowUpRecommendation[];
}

export interface Notification {
  id: string;
  event_type: string;
  title: string;
  message: string;
  related_type: string | null;
  related_id: string | null;
  is_read: boolean;
  created_at: string;
}

export interface NotificationList {
  notifications: Notification[];
  unread_count: number;
}

export interface CompanyImportPreview {
  filename: string;
  columns: string[];
  total_rows: number;
  valid_count: number;
  failed_count: number;
  duplicate_count: number;
  skipped_count: number;
  sample_rows: Record<string, string>[];
  issues: {
    row_number: number;
    company_name?: string | null;
    kind: "invalid" | "duplicate" | "skipped";
    reasons: string[];
  }[];
}

export interface CompanyImportResult {
  filename: string;
  total_rows: number;
  successful_count: number;
  updated_count: number;
  failed_count: number;
  duplicate_count: number;
  skipped_count: number;
  contacts_created: number;
  contacts_updated: number;
  issues: CompanyImportPreview["issues"];
}

export async function getCompanies(): Promise<Company[]> {
  return apiRequest<Company[]>("/api/companies/");
}

export async function getDashboardData(
  companyId?: string,
  startDate?: string,
  endDate?: string,
): Promise<DashboardData> {
  const params = new URLSearchParams();
  if (companyId) params.set("company_id", companyId);
  if (startDate) params.set("start_date", startDate);
  if (endDate) params.set("end_date", endDate);
  const queryString = params.toString();
  return apiRequest<DashboardData>(
    queryString ? `/api/dashboard/?${queryString}` : "/api/dashboard/",
  );
}

export async function getNotifications(): Promise<NotificationList> {
  return apiRequest<NotificationList>("/api/notifications/");
}

export async function markNotificationRead(id: string): Promise<Notification> {
  return apiRequest<Notification>(
    `/api/notifications/${encodeURIComponent(id)}/read`,
    { method: "PATCH" },
  );
}

export async function markAllNotificationsRead(): Promise<{ updated_count: number }> {
  return apiRequest<{ updated_count: number }>("/api/notifications/read-all", {
    method: "POST",
  });
}

function companyImportForm(file: File) {
  const data = new FormData();
  data.append("file", file);
  return data;
}

export async function previewCompanyImport(file: File): Promise<CompanyImportPreview> {
  return apiRequest<CompanyImportPreview>("/api/companies/bulk-import/preview", {
    method: "POST",
    body: companyImportForm(file),
  });
}

export async function importCompanies(file: File): Promise<CompanyImportResult> {
  return apiRequest<CompanyImportResult>("/api/companies/bulk-import", {
    method: "POST",
    body: companyImportForm(file),
  });
}
