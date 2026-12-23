import {
  getStoredAccessToken,
  notifyUnauthorized,
} from "./authService";

const API_URL = import.meta.env.VITE_API_URL;

export interface Lead {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  company_name: string;
  company_id: string | null;
  job_title: string | null;
  status: string;
  deal_value?: number | null;
  notes: string | null;
  hubspot_id?: string | null;
  hubspot_synced_at?: string | null;
  hubspot_synced?: boolean | null;
  hubspot_sync_status?: string | null;
  hubspot_sync_error?: string | null;
  hubspot_sync_warning?: string | null;
  first_response_at?: string | null;
  converted_at?: string | null;
  created_at: string;
}

export interface LeadInput {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  company_name: string;
  job_title: string;
  status: string;
  deal_value: number | null;
  notes: string;
}

export type LeadImportField =
  | "first_name"
  | "last_name"
  | "email"
  | "phone"
  | "company_name"
  | "job_title"
  | "status"
  | "deal_value"
  | "notes";

export type LeadImportMapping = Record<LeadImportField, string>;

export interface LeadImportIssue {
  row_number: number;
  email: string | null;
  kind: "invalid" | "duplicate";
  reasons: string[];
}

export interface LeadImportPreview {
  filename: string;
  sheet_name: string | null;
  columns: string[];
  mapping: LeadImportMapping;
  total_rows: number;
  valid_count: number;
  failed_count: number;
  duplicate_count: number;
  company_count: number;
  ignored_blank_rows: number;
  sample_rows: {
    row_number: number;
    values: Record<string, string>;
  }[];
  issues: LeadImportIssue[];
}

export interface LeadImportResult {
  filename: string;
  total_rows: number;
  successful_count: number;
  failed_count: number;
  duplicate_count: number;
  company_count: number;
  companies_created: number;
  ignored_blank_rows: number;
  issues: LeadImportIssue[];
}

async function getErrorMessage(response: Response, fallback: string) {
  try {
    const body: { detail?: string | { msg?: string }[] } = await response.json();
    if (typeof body.detail === "string") {
      return body.detail;
    }
    if (Array.isArray(body.detail)) {
      return body.detail.map((error) => error.msg).filter(Boolean).join(", ");
    }
  } catch {
    // The server may return a non-JSON error response.
  }

  return fallback;
}

export async function apiRequest<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const headers = new Headers(init?.headers);
  if (typeof init?.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const token = getStoredAccessToken();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers,
  });
  if (!response.ok) {
    const message = await getErrorMessage(response, "The request failed.");
    if (
      response.status === 401 &&
      !path.startsWith("/api/auth/login") &&
      !path.startsWith("/api/auth/register")
    ) {
      notifyUnauthorized(message);
    }
    throw new Error(message);
  }

  return response.json();
}

export async function getLeads(): Promise<Lead[]> {
  return apiRequest<Lead[]>("/api/leads/");
}

export async function getLead(id: string): Promise<Lead> {
  return apiRequest<Lead>(`/api/leads/${encodeURIComponent(id)}`);
}

export async function createLead(lead: LeadInput): Promise<Lead> {
  return apiRequest<Lead>("/api/leads/", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(lead),
  });
}

export async function updateLead(id: string, lead: LeadInput): Promise<Lead> {
  return apiRequest<Lead>(`/api/leads/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(lead),
  });
}

export async function deleteLead(id: string): Promise<void> {
  await apiRequest<{ message: string }>(
    `/api/leads/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
    },
  );
}

function importFormData(file: File, mapping?: LeadImportMapping) {
  const formData = new FormData();
  formData.append("file", file);
  if (mapping) {
    formData.append("mapping", JSON.stringify(mapping));
  }
  return formData;
}

export async function previewLeadImport(
  file: File,
  mapping?: LeadImportMapping,
): Promise<LeadImportPreview> {
  return apiRequest<LeadImportPreview>("/api/leads/bulk-import/preview", {
    method: "POST",
    body: importFormData(file, mapping),
  });
}

export async function importLeads(
  file: File,
  mapping: LeadImportMapping,
): Promise<LeadImportResult> {
  return apiRequest<LeadImportResult>("/api/leads/bulk-import", {
    method: "POST",
    body: importFormData(file, mapping),
  });
}
