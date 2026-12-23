import { getStoredAccessToken, notifyUnauthorized } from "./authService";
import { apiRequest } from "./leadService";

const API_URL = import.meta.env.VITE_API_URL;

export type ConversationSourceType =
  | "manual"
  | "hubspot_meeting"
  | "hubspot_call"
  | "hubspot_note";

export type AttachmentCategory = "audio" | "video" | "image" | "document";
export type AttachmentProcessingStatus =
  | "UPLOADED"
  | "PROCESSING"
  | "COMPLETED"
  | "FAILED";

export interface LocalAttachmentEntry {
  localId: string;
  category: AttachmentCategory;
  filename: string;
  sizeBytes: number;
  progress: number;
  stage: "uploading" | "processing" | "completed" | "failed";
  errorMessage: string;
  serverAttachment: ConversationAttachment | null;
}

export const ATTACHMENT_CATEGORY_CONFIG: Record<
  AttachmentCategory,
  {
    label: string;
    extensions: string[];
    accept: string;
    formatsText: string;
    maxMb: number;
    maxBytes: number;
    allowedMimes: string[];
  }
> = {
  audio: {
    label: "Audio",
    extensions: [".mp3", ".wav", ".m4a"],
    accept: ".mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/mp4,audio/x-m4a",
    formatsText: "MP3, WAV, M4A (max 25 MB)",
    maxMb: 25,
    maxBytes: 25 * 1024 * 1024,
    allowedMimes: [
      "audio/mpeg",
      "audio/mp3",
      "audio/wav",
      "audio/x-wav",
      "audio/wave",
      "audio/vnd.wave",
      "audio/mp4",
      "audio/m4a",
      "audio/x-m4a",
      "audio/aac",
      "application/octet-stream",
    ],
  },
  video: {
    label: "Video",
    extensions: [".mp4", ".mov", ".webm"],
    accept: ".mp4,.mov,.webm,video/mp4,video/quicktime,video/webm",
    formatsText: "MP4, MOV, WebM (max 50 MB)",
    maxMb: 50,
    maxBytes: 50 * 1024 * 1024,
    allowedMimes: [
      "video/mp4",
      "application/mp4",
      "video/quicktime",
      "video/webm",
      "audio/webm",
      "application/octet-stream",
    ],
  },
  image: {
    label: "Images",
    extensions: [".jpg", ".jpeg", ".png", ".webp"],
    accept: ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp",
    formatsText: "JPG, JPEG, PNG, WebP (max 10 MB)",
    maxMb: 10,
    maxBytes: 10 * 1024 * 1024,
    allowedMimes: [
      "image/jpeg",
      "image/jpg",
      "image/pjpeg",
      "image/png",
      "image/webp",
      "application/octet-stream",
    ],
  },
  document: {
    label: "Documents",
    extensions: [".pdf", ".docx", ".txt"],
    accept:
      ".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain",
    formatsText: "PDF, DOCX, TXT (max 10 MB)",
    maxMb: 10,
    maxBytes: 10 * 1024 * 1024,
    allowedMimes: [
      "application/pdf",
      "application/x-pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/zip",
      "text/plain",
      "text/markdown",
      "application/octet-stream",
    ],
  },
};

export function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) {
    return `${Math.max(0, Math.round(bytes))} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateAttachmentFile(
  file: File,
  category: AttachmentCategory,
): string | null {
  const cfg = ATTACHMENT_CATEGORY_CONFIG[category];
  const lowerName = file.name.toLowerCase();
  const hasMatchingExt = cfg.extensions.some((ext) => lowerName.endsWith(ext));
  if (!hasMatchingExt) {
    return `"${file.name}" is not a supported ${cfg.label.toLowerCase()} file (${cfg.formatsText}).`;
  }
  if (file.size <= 0) {
    return `"${file.name}" is empty.`;
  }
  if (file.size > cfg.maxBytes) {
    return `"${file.name}" exceeds the ${cfg.maxMb} MB limit for ${cfg.label.toLowerCase()} files.`;
  }
  const normalizedMime = (file.type || "").split(";")[0].trim().toLowerCase();
  if (normalizedMime && !cfg.allowedMimes.includes(normalizedMime)) {
    return `"${file.name}" has an unsupported file MIME type (${normalizedMime}).`;
  }
  return null;
}

export type ActionItemStatus = "OPEN" | "IN_PROGRESS" | "COMPLETED";
export type ActionItemPriority = "LOW" | "MEDIUM" | "HIGH";
export type SentimentLevel = "Positive" | "Neutral" | "Cautious" | "Negative";
export type EngagementLevel = "High" | "Medium" | "Low";

export interface MeetingSummaryContent {
  executive_summary: string;
  key_points: string[];
  decisions_made: string[];
  participant_takeaways: string[];
}

export interface ConversationIntelligenceContent {
  overall_sentiment: SentimentLevel;
  sentiment_confidence?: number | null;
  sentiment_explanation?: string | null;
  sentiment_evidence?: string[];
  engagement_level: EngagementLevel;
  interest_level?: EngagementLevel | null;
  interest_explanation?: string | null;
  key_topics: string[];
  buying_signals: string[];
  hesitation_indicators?: string[];
  objections_or_risks: string[];
  pain_points: string[];
  satisfaction_indicators?: string[];
  concerns_and_expectations?: string[];
  recommended_next_steps: string[];
}

export interface ActionItem {
  id: string;
  conversation_id: string;
  lead_id: string | null;
  description: string;
  owner: string | null;
  priority: ActionItemPriority;
  due_date: string | null;
  status: ActionItemStatus;
  hubspot_task_id: string | null;
  created_at: string;
}

export interface ConversationAttachment {
  id: string;
  conversation_id: string | null;
  category: AttachmentCategory;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  extracted_text: string | null;
  processing_status: AttachmentProcessingStatus;
  processing_error: string | null;
  created_at: string;
}

export interface Conversation {
  id: string;
  lead_id: string | null;
  company_id: string | null;
  title: string;
  source_type: string;
  hubspot_engagement_id: string | null;
  transcript_text: string;
  meeting_date: string | null;
  summary: MeetingSummaryContent | null;
  intelligence: ConversationIntelligenceContent | null;
  action_items: ActionItem[];
  attachments?: ConversationAttachment[];
  created_at: string;
}

export interface ConversationAnalyzeInput {
  title: string;
  transcript_text: string;
  source_type?: ConversationSourceType;
  lead_id?: string | null;
  company_id?: string | null;
  meeting_date?: string | null;
  attachment_ids?: string[];
}

export type SentimentTrendDirection =
  | "improving"
  | "declining"
  | "stable"
  | "insufficient_data";

export interface SentimentDistributionSummary {
  total_conversations: number;
  analyzed_conversations: number;
  positive_count: number;
  neutral_count: number;
  cautious_count: number;
  negative_count: number;
  high_interest_count: number;
  medium_interest_count: number;
  low_interest_count: number;
  average_confidence: number | null;
  improving_groups: number;
  declining_groups: number;
  stable_groups: number;
}

export interface SentimentTrendPoint {
  conversation_id: string;
  title: string;
  source_type: string;
  timestamp: string;
  sentiment: SentimentLevel;
  polarity_score: number;
  sentiment_confidence: number | null;
  interest_level: EngagementLevel | null;
  engagement_level: EngagementLevel | null;
}

export interface CustomerSentimentTrendGroup {
  entity_type: "lead" | "company";
  entity_id: string;
  entity_name: string;
  subtitle: string | null;
  analyzed_count: number;
  latest_sentiment: SentimentLevel;
  latest_interest_level: EngagementLevel | null;
  latest_confidence: number | null;
  trend_direction: SentimentTrendDirection;
  polarity_delta: number | null;
  points: SentimentTrendPoint[];
}

export interface SentimentAnalyticsResponse {
  scope: "lead" | "company";
  summary: SentimentDistributionSummary;
  trends: CustomerSentimentTrendGroup[];
  notice: string;
}

export interface ActionItemUpdateInput {
  description?: string;
  owner?: string | null;
  priority?: ActionItemPriority;
  due_date?: string | null;
  status?: ActionItemStatus;
}

export function analyzeConversation(
  input: ConversationAnalyzeInput,
): Promise<Conversation> {
  return apiRequest<Conversation>("/api/conversations/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function getConversations(filters?: {
  lead_id?: string;
  company_id?: string;
  limit?: number;
}): Promise<Conversation[]> {
  const params = new URLSearchParams();
  if (filters?.lead_id) params.set("lead_id", filters.lead_id);
  if (filters?.company_id) params.set("company_id", filters.company_id);
  if (filters?.limit) params.set("limit", String(filters.limit));
  const query = params.toString();
  return apiRequest<Conversation[]>(
    `/api/conversations/${query ? `?${query}` : ""}`,
  );
}

export function getConversation(conversationId: string): Promise<Conversation> {
  return apiRequest<Conversation>(
    `/api/conversations/${encodeURIComponent(conversationId)}`,
  );
}

export function analyzeExistingConversation(
  conversationId: string,
): Promise<Conversation> {
  return apiRequest<Conversation>(
    `/api/conversations/${encodeURIComponent(conversationId)}/analyze`,
    { method: "POST" },
  );
}

export function getSentimentAnalytics(filters?: {
  scope?: "lead" | "company";
  lead_id?: string;
  company_id?: string;
}): Promise<SentimentAnalyticsResponse> {
  const params = new URLSearchParams();
  if (filters?.scope) params.set("scope", filters.scope);
  if (filters?.lead_id) params.set("lead_id", filters.lead_id);
  if (filters?.company_id) params.set("company_id", filters.company_id);
  const query = params.toString();
  return apiRequest<SentimentAnalyticsResponse>(
    `/api/conversations/sentiment-analytics${query ? `?${query}` : ""}`,
  );
}

export function updateActionItem(
  itemId: string,
  input: ActionItemUpdateInput,
): Promise<ActionItem> {
  return apiRequest<ActionItem>(
    `/api/conversations/action-items/${encodeURIComponent(itemId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}

export interface UploadAttachmentHandle {
  promise: Promise<ConversationAttachment>;
  abort: () => void;
}

export function uploadConversationAttachment(
  file: File,
  category: AttachmentCategory,
  onProgress?: (percent: number, stage: "uploading" | "processing") => void,
): UploadAttachmentHandle {
  const xhr = new XMLHttpRequest();

  const promise = new Promise<ConversationAttachment>((resolve, reject) => {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("category", category);

    xhr.open("POST", `${API_URL}/api/conversations/attachments`, true);
    const token = getStoredAccessToken();
    if (token) {
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
        onProgress?.(pct, pct >= 100 ? "processing" : "uploading");
      }
    };

    xhr.upload.onload = () => {
      onProgress?.(100, "processing");
    };

    xhr.onload = () => {
      let detail = "Unable to upload attachment.";
      try {
        const parsed = JSON.parse(xhr.responseText || "{}") as
          | ConversationAttachment
          | { detail?: string | { msg?: string }[] };

        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed as ConversationAttachment);
          return;
        }
        const errorBody = parsed as { detail?: string | { msg?: string }[] };
        if (typeof errorBody.detail === "string") {
          detail = errorBody.detail;
        } else if (Array.isArray(errorBody.detail)) {
          detail =
            errorBody.detail
              .map((err) => err.msg)
              .filter(Boolean)
              .join(", ") || detail;
        }
      } catch {
        // Keep fallback detail on non-JSON response.
      }

      if (xhr.status === 401) {
        notifyUnauthorized(detail);
      }
      reject(new Error(detail));
    };

    xhr.onerror = () => {
      reject(new Error("Network error while uploading attachment."));
    };

    xhr.onabort = () => {
      reject(new Error("Upload cancelled."));
    };

    xhr.send(formData);
  });

  return {
    promise,
    abort: () => xhr.abort(),
  };
}

export function retryConversationAttachment(
  attachmentId: string,
): Promise<ConversationAttachment> {
  return apiRequest<ConversationAttachment>(
    `/api/conversations/attachments/${encodeURIComponent(attachmentId)}/retry`,
    { method: "POST" },
  );
}

export function deleteConversationAttachment(
  attachmentId: string,
): Promise<{ deleted: boolean }> {
  return apiRequest<{ deleted: boolean }>(
    `/api/conversations/attachments/${encodeURIComponent(attachmentId)}`,
    { method: "DELETE" },
  );
}

export async function downloadConversationAttachment(
  attachment: Pick<ConversationAttachment, "id" | "original_filename">,
): Promise<void> {
  const token = getStoredAccessToken();
  const response = await fetch(
    `${API_URL}/api/conversations/attachments/${encodeURIComponent(attachment.id)}/download`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    },
  );
  if (!response.ok) {
    if (response.status === 401) {
      notifyUnauthorized("Your session expired. Please sign in again.");
    }
    let message = "Unable to download attachment.";
    try {
      const body = (await response.json()) as { detail?: string };
      if (typeof body.detail === "string") {
        message = body.detail;
      }
    } catch {
      // Fallback error message.
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = attachment.original_filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
