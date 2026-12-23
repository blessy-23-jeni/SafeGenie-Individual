import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardList,
  Download,
  LoaderCircle,
  MessageSquare,
  Paperclip,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  analyzeConversation,
  analyzeExistingConversation,
  deleteConversationAttachment,
  downloadConversationAttachment,
  formatAttachmentSize,
  getConversation,
  getConversations,
  getSentimentAnalytics,
  retryConversationAttachment,
  updateActionItem,
  uploadConversationAttachment,
  type ActionItem,
  type ActionItemPriority,
  type ActionItemStatus,
  type AttachmentCategory,
  type Conversation,
  type ConversationAttachment,
  type LocalAttachmentEntry,
  type SentimentAnalyticsResponse,
} from "../services/conversationService";
import {
  getHubSpotStatus,
  pullHubSpotContactsAndCompanies,
  pullHubSpotEngagements,
  type HubSpotEngagementPullResult,
  type HubSpotPullSyncResult,
  type HubSpotStatus,
} from "../services/hubspotService";
import type { Lead } from "../services/leadService";
import type { Company } from "../services/platformService";
import CompanySelector from "./CompanySelector";
import ConversationAttachmentModal, {
  AttachmentCategoryIcon,
} from "./ConversationAttachmentModal";
import LeadSelect from "./LeadSelect";
import SentimentAnalyticsPanel from "./SentimentAnalyticsPanel";

const fieldClasses =
  "violet-dusk-input w-full rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-2 text-sm text-[#2B1D2B] outline-none placeholder:text-[#765F76] focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]";

const filterSelectClasses =
  "violet-dusk-input h-9 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 text-xs text-[#2B1D2B] outline-none focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]";

const sentimentStyles: Record<string, string> = {
  Positive: "border border-[#F6DBC0] bg-[#F6DBC0]/80 text-[#502D55]",
  Neutral: "border border-[#E9DCD5] bg-[#F8F4E9] text-[#765F76]",
  Cautious: "border border-[#EADBE7] bg-[#EADBE7]/80 text-[#502D55]",
  Negative: "border border-[#935073]/30 bg-[#935073]/15 text-[#935073]",
};

const statusStyles: Record<ActionItemStatus, string> = {
  OPEN: "bg-[#EADBE7] text-[#502D55]",
  IN_PROGRESS: "bg-[#F6DBC0] text-[#502D55]",
  COMPLETED: "bg-[#502D55] text-white",
};

const priorityStyles: Record<ActionItemPriority, string> = {
  HIGH: "bg-[#935073] text-white",
  MEDIUM: "bg-[#F6DBC0] text-[#502D55]",
  LOW: "border border-[#E9DCD5] bg-[#FFFCF7] text-[#765F76]",
};

const sourceLabels: Record<string, string> = {
  manual: "Manual Transcript",
  hubspot_meeting: "HubSpot Meeting",
  hubspot_call: "HubSpot Call",
  hubspot_note: "HubSpot Note",
};

function formatDateDDMMYYYY(value: string): string {
  const dateOnlyMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch) {
    return `${dateOnlyMatch[3]}/${dateOnlyMatch[2]}/${dateOnlyMatch[1]}`;
  }
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  const day = String(dt.getDate()).padStart(2, "0");
  const month = String(dt.getMonth() + 1).padStart(2, "0");
  const year = dt.getFullYear();
  return `${day}/${month}/${year}`;
}

function formatDateTimeDDMMYYYY(value: string): string {
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  const time = dt.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${formatDateDDMMYYYY(value)}, ${time}`;
}

function toLocalDateTimeInputValue(value: string): string {
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return "";
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, "0");
  const day = String(dt.getDate()).padStart(2, "0");
  const hours = String(dt.getHours()).padStart(2, "0");
  const minutes = String(dt.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

interface ConversationsPageProps {
  leads: Lead[];
  companies?: Company[];
  selectedCompanyId?: string;
  searchQuery?: string;
  onRefresh?: () => void;
}

function BulletSection({
  title,
  items,
  emptyLabel = "None identified.",
}: {
  title: string;
  items: string[];
  emptyLabel?: string;
}) {
  return (
    <div className="min-w-0">
      <h5 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[#765F76]">
        {title}
      </h5>
      {items.length === 0 ? (
        <p className="text-sm text-[#765F76]">{emptyLabel}</p>
      ) : (
        <ul className="space-y-1.5 text-sm text-[#2B1D2B]">
          {items.map((item, index) => (
            <li key={`${index}-${item}`} className="flex gap-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#935073]" />
              <span className="break-words">{item}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ActionItemRow({
  item,
  onUpdated,
}: {
  item: ActionItem;
  onUpdated: (updated: ActionItem) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [description, setDescription] = useState(item.description);
  const [owner, setOwner] = useState(item.owner ?? "");
  const [priority, setPriority] = useState<ActionItemPriority>(item.priority);
  const [dueDate, setDueDate] = useState(item.due_date ?? "");
  const [status, setStatus] = useState<ActionItemStatus>(item.status);

  function startEditing() {
    setDescription(item.description);
    setOwner(item.owner ?? "");
    setPriority(item.priority);
    setDueDate(item.due_date ?? "");
    setStatus(item.status);
    setError("");
    setEditing(true);
  }

  async function quickStatusChange(nextStatus: ActionItemStatus) {
    setSaving(true);
    setError("");
    try {
      const updated = await updateActionItem(item.id, { status: nextStatus });
      onUpdated(updated);
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : "Unable to update action item.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function saveEdits(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!description.trim()) {
      setError("Description cannot be blank.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const updated = await updateActionItem(item.id, {
        description: description.trim(),
        owner: owner.trim() || null,
        priority,
        due_date: dueDate || null,
        status,
      });
      onUpdated(updated);
      setEditing(false);
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : "Unable to save action item.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/65 p-3.5 transition hover:border-[#935073]/40">
      {editing ? (
        <form onSubmit={saveEdits} className="space-y-2.5">
          <input
            required
            maxLength={600}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            aria-label="Action item description"
            className={fieldClasses}
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <input
              maxLength={150}
              placeholder="Owner (optional)"
              value={owner}
              onChange={(event) => setOwner(event.target.value)}
              aria-label="Action item owner"
              className={fieldClasses}
            />
            <select
              value={priority}
              onChange={(event) =>
                setPriority(event.target.value as ActionItemPriority)
              }
              aria-label="Action item priority"
              className={fieldClasses}
            >
              <option value="HIGH">HIGH</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="LOW">LOW</option>
            </select>
            <input
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
              aria-label="Action item due date"
              className={fieldClasses}
            />
            <select
              value={status}
              onChange={(event) =>
                setStatus(event.target.value as ActionItemStatus)
              }
              aria-label="Action item status"
              className={fieldClasses}
            >
              <option value="OPEN">OPEN</option>
              <option value="IN_PROGRESS">IN_PROGRESS</option>
              <option value="COMPLETED">COMPLETED</option>
            </select>
          </div>
          {error && (
            <p role="alert" className="text-xs font-medium text-[#935073]">
              {error}
            </p>
          )}
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#935073] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#502D55] disabled:opacity-60"
            >
              {saving ? (
                <LoaderCircle size={13} className="animate-spin" />
              ) : (
                <Check size={13} />
              )}
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setError("");
                setDescription(item.description);
                setOwner(item.owner ?? "");
                setPriority(item.priority);
                setDueDate(item.due_date ?? "");
                setStatus(item.status);
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3.5 py-1.5 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED]"
            >
              <X size={13} />
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-1.5">
            <p
              className={`text-sm font-medium ${
                item.status === "COMPLETED"
                  ? "text-[#765F76] line-through"
                  : "text-[#2B1D2B]"
              }`}
            >
              {item.description}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#765F76]">
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${priorityStyles[item.priority]}`}
              >
                {item.priority}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusStyles[item.status]}`}
              >
                {item.status.replace("_", " ")}
              </span>
              <span>Owner: {item.owner || "Unassigned"}</span>
              <span>
                Due: {item.due_date ? formatDateDDMMYYYY(item.due_date) : "Not set"}
              </span>
            </div>
            {error && (
              <p role="alert" className="text-xs font-medium text-[#935073]">
                {error}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <select
              aria-label={`Update status for ${item.description}`}
              value={item.status}
              disabled={saving}
              onChange={(event) =>
                void quickStatusChange(event.target.value as ActionItemStatus)
              }
              className="violet-dusk-input h-8 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 text-xs text-[#2B1D2B] outline-none focus:border-[#935073]"
            >
              <option value="OPEN">OPEN</option>
              <option value="IN_PROGRESS">IN_PROGRESS</option>
              <option value="COMPLETED">COMPLETED</option>
            </select>
            <button
              type="button"
              aria-label="Edit action item"
              onClick={startEditing}
              className="rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] p-1.5 text-[#765F76] transition hover:bg-[#F0E5ED] hover:text-[#502D55]"
            >
              <Pencil size={13} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ConversationsPage({
  leads,
  companies = [],
  selectedCompanyId = "",
  searchQuery = "",
  onRefresh = () => {},
}: ConversationsPageProps) {
  const [hubspotStatus, setHubspotStatus] = useState<HubSpotStatus | null>(null);
  const [hubspotStatusLoading, setHubspotStatusLoading] = useState(true);
  const [hubspotStatusError, setHubspotStatusError] = useState("");
  const [contactsSyncing, setContactsSyncing] = useState(false);
  const [contactsSyncError, setContactsSyncError] = useState("");
  const [contactsSyncResult, setContactsSyncResult] =
    useState<HubSpotPullSyncResult | null>(null);
  const [engagementsPulling, setEngagementsPulling] = useState(false);
  const [engagementsPullError, setEngagementsPullError] = useState("");
  const [engagementsPullResult, setEngagementsPullResult] =
    useState<HubSpotEngagementPullResult | null>(null);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [listSearch, setListSearch] = useState("");
  const [sentimentFilter, setSentimentFilter] = useState("ALL");
  const [sourceFilter, setSourceFilter] = useState("ALL");

  const [selectedConversation, setSelectedConversation] =
    useState<Conversation | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");

  const [title, setTitle] = useState("");
  const [transcriptText, setTranscriptText] = useState("");
  const [formCompanyId, setFormCompanyId] = useState(selectedCompanyId);
  const [formLeadId, setFormLeadId] = useState("");
  const [meetingDate, setMeetingDate] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState("");
  const [attachModalOpen, setAttachModalOpen] = useState(false);
  const [attachments, setAttachments] = useState<LocalAttachmentEntry[]>([]);
  const [downloadingAttachmentId, setDownloadingAttachmentId] = useState<
    string | null
  >(null);
  const [attachmentDownloadError, setAttachmentDownloadError] = useState("");
  const uploadAbortRefs = useRef<Map<string, () => void>>(new Map());
  const [sentimentScope, setSentimentScope] = useState<"lead" | "company">(
    "lead",
  );
  const [sentimentAnalytics, setSentimentAnalytics] =
    useState<SentimentAnalyticsResponse | null>(null);
  const [sentimentLoading, setSentimentLoading] = useState(true);
  const [sentimentError, setSentimentError] = useState("");
  const [inPlaceAnalyzingId, setInPlaceAnalyzingId] = useState<string | null>(
    null,
  );
  const [inPlaceAnalyzeError, setInPlaceAnalyzeError] = useState("");
  const savedScrollRef = useRef<HTMLDivElement | null>(null);
  const analysisScrollRef = useRef<HTMLDivElement | null>(null);

  const loadSentimentAnalytics = useCallback(async () => {
    setSentimentLoading(true);
    setSentimentError("");
    try {
      const data = await getSentimentAnalytics({
        scope: sentimentScope,
        company_id: selectedCompanyId || undefined,
      });
      setSentimentAnalytics(data);
    } catch (error) {
      setSentimentError(
        error instanceof Error
          ? error.message
          : "Unable to load customer sentiment analytics.",
      );
    } finally {
      setSentimentLoading(false);
    }
  }, [sentimentScope, selectedCompanyId]);

  const loadHubSpotStatus = useCallback(async () => {
    setHubspotStatusLoading(true);
    setHubspotStatusError("");
    try {
      setHubspotStatus(await getHubSpotStatus());
    } catch (error) {
      setHubspotStatus(null);
      setHubspotStatusError(
        error instanceof Error
          ? error.message
          : "Unable to verify HubSpot status.",
      );
    } finally {
      setHubspotStatusLoading(false);
    }
  }, []);

  const loadConversationsList = useCallback(async () => {
    setListLoading(true);
    setListError("");
    try {
      const items = await getConversations(
        selectedCompanyId ? { company_id: selectedCompanyId } : undefined,
      );
      setConversations(items);
    } catch (error) {
      setListError(
        error instanceof Error
          ? error.message
          : "Unable to load saved conversations.",
      );
    } finally {
      setListLoading(false);
    }
  }, [selectedCompanyId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      void loadHubSpotStatus();
      void loadConversationsList();
      void loadSentimentAnalytics();
    });
    return () => {
      active = false;
    };
  }, [loadHubSpotStatus, loadConversationsList, loadSentimentAnalytics]);

  const selectableLeads = useMemo(() => {
    if (!formCompanyId) return leads;
    return leads.filter((lead) => lead.company_id === formCompanyId);
  }, [leads, formCompanyId]);

  const companyNameMap = useMemo(
    () => new Map(companies.map((company) => [company.id, company.company_name])),
    [companies],
  );
  const leadNameMap = useMemo(
    () =>
      new Map(
        leads.map((lead) => [
          lead.id,
          `${lead.first_name} ${lead.last_name}`.trim(),
        ]),
      ),
    [leads],
  );

  const selectedCompany = useMemo(
    () => companies.find((company) => company.id === selectedCompanyId),
    [companies, selectedCompanyId],
  );

  const filteredConversations = useMemo(() => {
    const headerQuery = searchQuery.trim().toLowerCase();
    const localQuery = listSearch.trim().toLowerCase();

    return conversations.filter((conversation) => {
      const sentiment = conversation.intelligence?.overall_sentiment ?? "RAW";
      if (sentimentFilter !== "ALL" && sentiment !== sentimentFilter) {
        return false;
      }

      if (sourceFilter === "hubspot") {
        if (!conversation.source_type.startsWith("hubspot_")) return false;
      } else if (
        sourceFilter !== "ALL" &&
        conversation.source_type !== sourceFilter
      ) {
        return false;
      }

      const companyName = conversation.company_id
        ? (companyNameMap.get(conversation.company_id) ?? "")
        : "";
      const leadName = conversation.lead_id
        ? (leadNameMap.get(conversation.lead_id) ?? "")
        : "";
      const searchable = [
        conversation.title,
        conversation.transcript_text,
        sourceLabels[conversation.source_type] ?? conversation.source_type,
        companyName,
        leadName,
        conversation.summary?.executive_summary ?? "",
      ]
        .join(" ")
        .toLowerCase();

      if (headerQuery && !searchable.includes(headerQuery)) return false;
      if (localQuery && !searchable.includes(localQuery)) return false;
      return true;
    });
  }, [
    conversations,
    searchQuery,
    listSearch,
    sentimentFilter,
    sourceFilter,
    companyNameMap,
    leadNameMap,
  ]);

  useEffect(() => {
    const containers = [savedScrollRef.current, analysisScrollRef.current].filter(
      (el): el is HTMLDivElement => el !== null,
    );
    if (containers.length === 0) return;

    function handleWheel(event: WheelEvent) {
      if (window.innerWidth < 1280 || event.ctrlKey || event.deltaY === 0) {
        return;
      }
      const target = event.currentTarget as HTMLDivElement | null;
      if (!target) return;
      const atTop = target.scrollTop <= 0 && event.deltaY < 0;
      const atBottom =
        target.scrollTop + target.clientHeight >= target.scrollHeight - 1 &&
        event.deltaY > 0;
      if (atTop || atBottom) {
        event.preventDefault();
      }
    }

    for (const el of containers) {
      el.addEventListener("wheel", handleWheel, { passive: false });
    }
    return () => {
      for (const el of containers) {
        el.removeEventListener("wheel", handleWheel);
      }
    };
  }, [selectedConversation?.id, filteredConversations.length, listLoading, detailLoading]);

  async function openConversation(conversationId: string) {
    setDetailLoading(true);
    setDetailError("");
    setAttachmentDownloadError("");
    try {
      const detail = await getConversation(conversationId);
      setSelectedConversation(detail);
    } catch (error) {
      setDetailError(
        error instanceof Error
          ? error.message
          : "Unable to load conversation details.",
      );
    } finally {
      setDetailLoading(false);
    }
  }

  function appendExtractedTranscript(attachment: ConversationAttachment) {
    const extracted = attachment.extracted_text?.trim();
    if (!extracted) return;
    const block = `[${attachment.category.toUpperCase()}: ${attachment.original_filename}]\n${extracted}`;
    setTranscriptText((prev) => {
      if (prev.includes(block)) return prev;
      if (!prev.trim()) return block.slice(0, 50000);
      return `${prev.trim()}\n\n${block}`.slice(0, 50000);
    });
  }

  function removeExtractedBlock(attachment: ConversationAttachment | null) {
    const extracted = attachment?.extracted_text?.trim();
    if (!attachment || !extracted) return;
    const block = `[${attachment.category.toUpperCase()}: ${attachment.original_filename}]\n${extracted}`;
    setTranscriptText((prev) => {
      if (!prev.includes(block)) return prev;
      return prev
        .replace(`\n\n${block}`, "")
        .replace(`${block}\n\n`, "")
        .replace(block, "")
        .trim();
    });
  }

  function handleUploadAttachments(
    files: File[],
    category: AttachmentCategory,
  ) {
    for (const file of files) {
      const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const initialEntry: LocalAttachmentEntry = {
        localId,
        category,
        filename: file.name,
        sizeBytes: file.size,
        progress: 0,
        stage: "uploading",
        errorMessage: "",
        serverAttachment: null,
      };
      setAttachments((prev) => [...prev, initialEntry]);

      const handle = uploadConversationAttachment(
        file,
        category,
        (percent, stage) => {
          setAttachments((prev) =>
            prev.map((item) =>
              item.localId === localId
                ? { ...item, progress: percent, stage }
                : item,
            ),
          );
        },
      );
      uploadAbortRefs.current.set(localId, handle.abort);

      void handle.promise
        .then((saved) => {
          uploadAbortRefs.current.delete(localId);
          const isCompleted = saved.processing_status === "COMPLETED";
          setAttachments((prev) =>
            prev.map((item) =>
              item.localId === localId
                ? {
                    ...item,
                    progress: 100,
                    stage: isCompleted ? "completed" : "failed",
                    errorMessage: saved.processing_error ?? "",
                    serverAttachment: saved,
                  }
                : item,
            ),
          );
          if (isCompleted) {
            appendExtractedTranscript(saved);
          }
        })
        .catch((uploadError) => {
          uploadAbortRefs.current.delete(localId);
          const message =
            uploadError instanceof Error
              ? uploadError.message
              : "Unable to upload attachment.";
          setAttachments((prev) =>
            prev.map((item) =>
              item.localId === localId
                ? {
                    ...item,
                    stage: "failed",
                    errorMessage: message,
                  }
                : item,
            ),
          );
        });
    }
  }

  function handleRetryAttachment(localId: string) {
    const target = attachments.find((item) => item.localId === localId);
    if (!target?.serverAttachment) return;
    const serverId = target.serverAttachment.id;

    setAttachments((prev) =>
      prev.map((item) =>
        item.localId === localId
          ? { ...item, stage: "processing", errorMessage: "" }
          : item,
      ),
    );

    void retryConversationAttachment(serverId)
      .then((updated) => {
        const isCompleted = updated.processing_status === "COMPLETED";
        setAttachments((prev) =>
          prev.map((item) =>
            item.localId === localId
              ? {
                  ...item,
                  stage: isCompleted ? "completed" : "failed",
                  errorMessage: updated.processing_error ?? "",
                  serverAttachment: updated,
                }
              : item,
          ),
        );
        if (isCompleted) {
          appendExtractedTranscript(updated);
        }
      })
      .catch((retryError) => {
        const message =
          retryError instanceof Error
            ? retryError.message
            : "Unable to retry processing.";
        setAttachments((prev) =>
          prev.map((item) =>
            item.localId === localId
              ? { ...item, stage: "failed", errorMessage: message }
              : item,
          ),
        );
      });
  }

  function handleRemoveAttachment(localId: string) {
    const target = attachments.find((item) => item.localId === localId);
    const abortFn = uploadAbortRefs.current.get(localId);
    if (abortFn) {
      abortFn();
      uploadAbortRefs.current.delete(localId);
    }

    setAttachments((prev) => prev.filter((item) => item.localId !== localId));
    if (target?.serverAttachment) {
      removeExtractedBlock(target.serverAttachment);
      void deleteConversationAttachment(target.serverAttachment.id).catch(
        () => {
          // Best-effort cleanup of unlinked attachment.
        },
      );
    }
  }

  async function handleDownloadSavedAttachment(
    attachment: ConversationAttachment,
  ) {
    setDownloadingAttachmentId(attachment.id);
    setAttachmentDownloadError("");
    try {
      await downloadConversationAttachment(attachment);
    } catch (downloadErr) {
      setAttachmentDownloadError(
        downloadErr instanceof Error
          ? downloadErr.message
          : "Unable to download attachment.",
      );
    } finally {
      setDownloadingAttachmentId(null);
    }
  }

  async function handleSyncContactsAndCompanies() {
    setContactsSyncing(true);
    setContactsSyncError("");
    try {
      const result = await pullHubSpotContactsAndCompanies();
      setContactsSyncResult(result);
      onRefresh();
    } catch (error) {
      setContactsSyncError(
        error instanceof Error
          ? error.message
          : "Unable to sync HubSpot contacts and companies.",
      );
    } finally {
      setContactsSyncing(false);
    }
  }

  async function handleAnalyzeExistingInPlace(conversationId: string) {
    setInPlaceAnalyzingId(conversationId);
    setInPlaceAnalyzeError("");
    try {
      const updated = await analyzeExistingConversation(conversationId);
      setSelectedConversation(updated);
      setConversations((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      await loadSentimentAnalytics();
      onRefresh();
    } catch (error) {
      setInPlaceAnalyzeError(
        error instanceof Error
          ? error.message
          : "Unable to analyze existing conversation.",
      );
    } finally {
      setInPlaceAnalyzingId(null);
    }
  }

  async function handlePullEngagements() {
    setEngagementsPulling(true);
    setEngagementsPullError("");
    try {
      const result = await pullHubSpotEngagements();
      setEngagementsPullResult(result);
      await Promise.all([loadConversationsList(), loadSentimentAnalytics()]);
      onRefresh();
    } catch (error) {
      setEngagementsPullError(
        error instanceof Error
          ? error.message
          : "Unable to pull HubSpot engagements.",
      );
    } finally {
      setEngagementsPulling(false);
    }
  }

  async function handleAnalyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedTranscript = transcriptText.trim();
    if (!trimmedTitle) {
      setAnalyzeError("Enter a conversation or meeting title.");
      return;
    }
    if (
      attachments.some(
        (item) => item.stage === "uploading" || item.stage === "processing",
      )
    ) {
      setAnalyzeError(
        "Wait for active attachment uploads to finish or remove pending files before analyzing.",
      );
      return;
    }
    if (trimmedTranscript.length < 10) {
      setAnalyzeError(
        "Paste at least 10 characters of meeting or call transcript text, or attach a file to extract content.",
      );
      return;
    }

    const attachmentIds = attachments
      .map((item) => item.serverAttachment?.id)
      .filter((id): id is string => Boolean(id));

    setAnalyzing(true);
    setAnalyzeError("");
    try {
      const created = await analyzeConversation({
        title: trimmedTitle,
        transcript_text: trimmedTranscript,
        source_type: "manual",
        lead_id: formLeadId || null,
        company_id: formCompanyId || null,
        meeting_date: meetingDate ? new Date(meetingDate).toISOString() : null,
        attachment_ids: attachmentIds,
      });
      setSelectedConversation(created);
      setTitle("");
      setTranscriptText("");
      setMeetingDate("");
      setAttachments([]);
      await Promise.all([loadConversationsList(), loadSentimentAnalytics()]);
      onRefresh();
    } catch (error) {
      setAnalyzeError(
        error instanceof Error
          ? error.message
          : "Unable to analyze conversation.",
      );
    } finally {
      setAnalyzing(false);
    }
  }

  function handleActionItemUpdated(updatedItem: ActionItem) {
    setSelectedConversation((current) =>
      current && current.id === updatedItem.conversation_id
        ? {
            ...current,
            action_items: current.action_items.map((item) =>
              item.id === updatedItem.id ? updatedItem : item,
            ),
          }
        : current,
    );
    setConversations((current) =>
      current.map((conversation) =>
        conversation.id === updatedItem.conversation_id
          ? {
              ...conversation,
              action_items: conversation.action_items.map((item) =>
                item.id === updatedItem.id ? updatedItem : item,
              ),
            }
          : conversation,
      ),
    );
  }

  function loadConversationIntoAnalyzer(conversation: Conversation) {
    setTitle(conversation.title);
    setTranscriptText(conversation.transcript_text);
    setFormCompanyId(conversation.company_id ?? "");
    setFormLeadId(conversation.lead_id ?? "");
    if (conversation.meeting_date) {
      setMeetingDate(toLocalDateTimeInputValue(conversation.meeting_date));
    } else {
      setMeetingDate("");
    }
    setAnalyzeError("");
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold tracking-tight text-[#2B1D2B]">
            Conversations
          </h2>
          <p className="mt-0.5 text-sm text-[#765F76]">
            Analyze call transcripts, review AI meeting summaries, track action
            items, and sync HubSpot engagements
          </p>
        </div>

        <div className="inline-flex shrink-0 items-center gap-2 self-start rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3.5 py-2 text-xs font-medium text-[#2B1D2B] shadow-[0_2px_10px_-6px_rgba(80,45,85,0.14)] sm:self-auto">
          <MessageSquare size={14} className="text-[#935073]" />
          <span>
            {selectedCompany ? selectedCompany.company_name : "All Companies"}
          </span>
          <span className="text-[#E9DCD5]">|</span>
          <span className="text-[#765F76]">
            {filteredConversations.length} conversation
            {filteredConversations.length === 1 ? "" : "s"}
          </span>
        </div>
      </div>

      <section className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-[#2B1D2B]">
                HubSpot Integration (Pull-Only)
              </h3>
              {hubspotStatusLoading ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E9DCD5] bg-[#F8F4E9] px-2.5 py-0.5 text-xs font-medium text-[#765F76]">
                  <LoaderCircle size={12} className="animate-spin text-[#935073]" />
                  Checking HubSpot…
                </span>
              ) : hubspotStatus?.connected ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F6DBC0] bg-[#F6DBC0]/75 px-2.5 py-0.5 text-xs font-semibold text-[#502D55]">
                  <CheckCircle2 size={12} className="text-[#502D55]" />
                  Connected
                  {hubspotStatus.portal_id
                    ? ` · Portal ${hubspotStatus.portal_id}`
                    : ""}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#935073]/30 bg-[#EADBE7]/80 px-2.5 py-0.5 text-xs font-semibold text-[#935073]">
                  <AlertCircle size={12} />
                  Disconnected
                </span>
              )}
            </div>
            <p className="text-xs text-[#765F76]">
              {hubspotStatusError ||
                hubspotStatus?.message ||
                "Sync HubSpot contacts, companies, meetings, calls, and notes."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadHubSpotStatus()}
              disabled={hubspotStatusLoading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3.5 py-2 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED] disabled:opacity-60"
            >
              <RefreshCw
                size={14}
                className={hubspotStatusLoading ? "animate-spin" : ""}
              />
              Check status
            </button>
            <button
              type="button"
              onClick={() => void handleSyncContactsAndCompanies()}
              disabled={contactsSyncing || !hubspotStatus?.connected}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#502D55] px-3.5 py-2 text-xs font-medium text-white shadow-xs transition hover:bg-[#935073] disabled:opacity-60"
            >
              {contactsSyncing ? (
                <LoaderCircle size={14} className="animate-spin" />
              ) : (
                <RefreshCw size={14} />
              )}
              {contactsSyncing
                ? "Syncing contacts & companies…"
                : "Sync HubSpot Contacts & Companies"}
            </button>
            <button
              type="button"
              onClick={() => void handlePullEngagements()}
              disabled={engagementsPulling || !hubspotStatus?.connected}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#935073] px-3.5 py-2 text-xs font-medium text-white shadow-xs transition hover:bg-[#502D55] disabled:opacity-60"
            >
              {engagementsPulling ? (
                <LoaderCircle size={14} className="animate-spin" />
              ) : (
                <RefreshCw size={14} />
              )}
              {engagementsPulling
                ? "Pulling engagements…"
                : "Pull HubSpot Engagements"}
            </button>
          </div>
        </div>

        {contactsSyncError && (
          <p
            role="alert"
            className="mt-3 flex items-center gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/60 px-3.5 py-2.5 text-xs text-[#502D55]"
          >
            <AlertCircle size={15} className="shrink-0 text-[#935073]" />
            {contactsSyncError}
          </p>
        )}

        {contactsSyncResult && (
          <div className="mt-3 rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/35 p-3.5 text-xs">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-[#502D55]">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <CheckCircle2 size={14} className="text-[#935073]" />
                Contacts &amp; companies sync completed
              </span>
              <span className="text-[11px] text-[#765F76]">
                {formatDateTimeDDMMYYYY(contactsSyncResult.synced_at)}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#2B1D2B]">
              <span>
                <strong>Companies fetched:</strong>{" "}
                {contactsSyncResult.companies_fetched}
              </span>
              <span>
                <strong>Companies created:</strong>{" "}
                {contactsSyncResult.companies_created}
              </span>
              <span>
                <strong>Companies updated:</strong>{" "}
                {contactsSyncResult.companies_updated}
              </span>
              <span>
                <strong>Contacts fetched:</strong>{" "}
                {contactsSyncResult.contacts_fetched}
              </span>
              <span>
                <strong>Leads created:</strong>{" "}
                {contactsSyncResult.leads_created}
              </span>
              <span>
                <strong>Leads updated:</strong>{" "}
                {contactsSyncResult.leads_updated}
              </span>
              <span>
                <strong>Leads skipped:</strong>{" "}
                {contactsSyncResult.leads_skipped}
              </span>
            </div>
            {contactsSyncResult.issues.length > 0 && (
              <ul className="mt-2 space-y-1 border-t border-[#E9DCD5] pt-2 text-[#935073]">
                {contactsSyncResult.issues.map((issue, idx) => (
                  <li key={`sync-${issue.hubspot_id ?? "none"}-${idx}`}>
                    [{issue.object_type}]{" "}
                    {issue.identifier || issue.hubspot_id || "Record"}:{" "}
                    {issue.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {engagementsPullError && (
          <p
            role="alert"
            className="mt-3 flex items-center gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/60 px-3.5 py-2.5 text-xs text-[#502D55]"
          >
            <AlertCircle size={15} className="shrink-0 text-[#935073]" />
            {engagementsPullError}
          </p>
        )}

        {engagementsPullResult && (
          <div className="mt-3 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/80 p-3.5 text-xs">
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#2B1D2B]">
              <span>
                <strong>Fetched:</strong> {engagementsPullResult.meetings_fetched}{" "}
                meeting(s), {engagementsPullResult.calls_fetched} call(s),{" "}
                {engagementsPullResult.notes_fetched} note(s)
              </span>
              <span>
                <strong>Created:</strong>{" "}
                {engagementsPullResult.conversations_created}
              </span>
              <span>
                <strong>Updated:</strong>{" "}
                {engagementsPullResult.conversations_updated}
              </span>
              <span>
                <strong>Unchanged:</strong>{" "}
                {engagementsPullResult.conversations_unchanged}
              </span>
              <span>
                <strong>Skipped:</strong>{" "}
                {engagementsPullResult.conversations_skipped}
              </span>
            </div>
            {engagementsPullResult.issues.length > 0 && (
              <ul className="mt-2 space-y-1 border-t border-[#E9DCD5] pt-2 text-[#935073]">
                {engagementsPullResult.issues.map((issue, idx) => (
                  <li key={`${issue.hubspot_id ?? "none"}-${idx}`}>
                    [{issue.object_type}]{" "}
                    {issue.identifier || issue.hubspot_id || "Record"}:{" "}
                    {issue.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <SentimentAnalyticsPanel
        analytics={sentimentAnalytics}
        loading={sentimentLoading}
        error={sentimentError}
        scope={sentimentScope}
        onChangeScope={setSentimentScope}
        onSelectConversation={(conversationId) =>
          void openConversation(conversationId)
        }
      />

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(340px,0.92fr)_minmax(0,1.4fr)]">
        <div className="space-y-4">
          <section className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
            <div className="mb-4 flex items-start gap-3">
              <div className="rounded-xl bg-[#EADBE7]/75 p-2.5 text-[#502D55]">
                <Sparkles size={18} />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#2B1D2B]">
                  Analyze conversation transcript
                </h3>
                <p className="mt-0.5 text-xs text-[#765F76]">
                  Summarize meetings, surface buying signals, and extract action
                  items.
                </p>
              </div>
            </div>

            <form onSubmit={handleAnalyze} className="space-y-3">
              <label className="block space-y-1 text-xs font-medium text-[#2B1D2B]">
                Title
                <input
                  required
                  maxLength={255}
                  placeholder="e.g. Q1 Discovery Call with CTO"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  className={fieldClasses}
                />
              </label>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <span className="block text-xs font-medium text-[#2B1D2B]">
                    Company (optional)
                  </span>
                  <CompanySelector
                    companies={companies}
                    value={formCompanyId}
                    onChange={(nextCompanyId) => {
                      setFormCompanyId(nextCompanyId);
                      if (formLeadId) {
                        const chosenLead = leads.find(
                          (item) => item.id === formLeadId,
                        );
                        if (
                          nextCompanyId &&
                          chosenLead?.company_id !== nextCompanyId
                        ) {
                          setFormLeadId("");
                        }
                      }
                    }}
                    label="Select company for conversation"
                    buttonClassName="flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 text-sm text-[#2B1D2B] outline-none transition hover:border-[#935073] focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]"
                  />
                </div>
                <label className="block space-y-1 text-xs font-medium text-[#2B1D2B]">
                  Meeting date (optional)
                  <input
                    type="datetime-local"
                    value={meetingDate}
                    onChange={(event) => setMeetingDate(event.target.value)}
                    className={fieldClasses}
                  />
                </label>
              </div>

              <LeadSelect
                leads={selectableLeads}
                value={formLeadId}
                required={false}
                onChange={(leadId) => {
                  setFormLeadId(leadId);
                  if (leadId) {
                    const chosenLead = leads.find((item) => item.id === leadId);
                    if (chosenLead?.company_id) {
                      setFormCompanyId(chosenLead.company_id);
                    }
                  }
                }}
                labelClassName="block space-y-1 text-xs font-medium text-[#2B1D2B]"
                selectClassName={fieldClasses}
                emptyHintClassName="block text-xs font-normal text-[#935073]"
              />

              <label className="block space-y-1 text-xs font-medium text-[#2B1D2B]">
                Meeting or call transcript
                <textarea
                  required
                  rows={5}
                  maxLength={50000}
                  placeholder="Paste meeting notes or call transcript here…"
                  value={transcriptText}
                  onChange={(event) => setTranscriptText(event.target.value)}
                  className={fieldClasses}
                />
              </label>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setAttachModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9] px-3 py-1.5 text-xs font-semibold text-[#502D55] transition hover:border-[#935073]/60 hover:bg-[#F0E5ED]"
                  >
                    <Paperclip size={13} className="text-[#935073]" />
                    Attach File
                    {attachments.length > 0 && (
                      <span className="rounded-full bg-[#502D55] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        {attachments.length}
                      </span>
                    )}
                  </button>
                  <span className="text-[11px] text-[#765F76]">
                    Audio, video, images, PDF/DOCX/TXT
                  </span>
                </div>

                {attachments.length > 0 && (
                  <div className="space-y-1.5 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/65 p-2.5">
                    {attachments.map((entry) => (
                      <div
                        key={entry.localId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E9DCD5]/80 bg-[#FFFCF7] px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <span className="text-[#935073]">
                            <AttachmentCategoryIcon
                              category={entry.category}
                              size={13}
                            />
                          </span>
                          <span className="truncate font-medium text-[#2B1D2B]">
                            {entry.filename}
                          </span>
                          <span className="shrink-0 text-[11px] text-[#765F76]">
                            ({formatAttachmentSize(entry.sizeBytes)})
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {entry.stage === "uploading" && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#502D55]">
                              <LoaderCircle
                                size={11}
                                className="animate-spin text-[#935073]"
                              />
                              {entry.progress}%
                            </span>
                          )}
                          {entry.stage === "processing" && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#502D55]">
                              <LoaderCircle
                                size={11}
                                className="animate-spin text-[#935073]"
                              />
                              Processing
                            </span>
                          )}
                          {entry.stage === "completed" && (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                              Ready
                            </span>
                          )}
                          {entry.stage === "failed" && (
                            <>
                              <span
                                title={entry.errorMessage}
                                className="rounded-full bg-[#EADBE7] px-2 py-0.5 text-[10px] font-semibold text-[#935073]"
                              >
                                Failed
                              </span>
                              {entry.serverAttachment && (
                                <button
                                  type="button"
                                  aria-label={`Retry ${entry.filename}`}
                                  onClick={() =>
                                    handleRetryAttachment(entry.localId)
                                  }
                                  className="rounded-md p-1 text-[#502D55] transition hover:bg-[#F0E5ED]"
                                >
                                  <RefreshCw size={12} />
                                </button>
                              )}
                            </>
                          )}
                          <button
                            type="button"
                            aria-label={`Remove ${entry.filename}`}
                            onClick={() =>
                              handleRemoveAttachment(entry.localId)
                            }
                            className="rounded-md p-1 text-[#765F76] transition hover:bg-[#F6DBC0]/65 hover:text-[#502D55]"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {analyzeError && (
                <p
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/60 px-3.5 py-2.5 text-xs text-[#502D55]"
                >
                  <AlertCircle size={15} className="mt-0.5 shrink-0 text-[#935073]" />
                  <span>{analyzeError}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={analyzing}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#935073] px-4 py-2.5 text-sm font-medium text-white shadow-xs transition hover:bg-[#502D55] disabled:opacity-60"
              >
                {analyzing ? (
                  <LoaderCircle size={16} className="animate-spin" />
                ) : (
                  <Sparkles size={16} />
                )}
                {analyzing ? "Analyzing…" : "Analyze Conversation"}
              </button>
            </form>
          </section>

          <section
            aria-label="Saved conversations panel"
            className="flex flex-col rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]"
          >
            <div className="shrink-0">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-[#2B1D2B]">
                      Saved conversations
                    </h3>
                    <span className="rounded-full bg-[#EADBE7] px-2 py-0.5 text-[11px] font-semibold text-[#502D55]">
                      {filteredConversations.length}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#765F76]">
                    {conversations.length} total record(s)
                    {selectedCompanyId ? " in selected company" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Refresh saved conversations"
                  onClick={() => void loadConversationsList()}
                  disabled={listLoading}
                  className="rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] p-2 text-[#765F76] transition hover:bg-[#F0E5ED] hover:text-[#502D55] disabled:opacity-50"
                >
                  <RefreshCw
                    size={15}
                    className={listLoading ? "animate-spin" : ""}
                  />
                </button>
              </div>

              <div className="mb-3 space-y-2">
              <label className="relative flex items-center">
                <span className="sr-only">Filter saved conversations</span>
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 text-[#765F76]"
                />
                <input
                  type="search"
                  value={listSearch}
                  onChange={(event) => setListSearch(event.target.value)}
                  placeholder="Filter by title, transcript, or contact..."
                  className="violet-dusk-input h-9 w-full rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] pl-8 pr-3 text-xs text-[#2B1D2B] outline-none placeholder:text-[#765F76] focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Filter by sentiment"
                  value={sentimentFilter}
                  onChange={(event) => setSentimentFilter(event.target.value)}
                  className={filterSelectClasses}
                >
                  <option value="ALL">All sentiments</option>
                  <option value="Positive">Positive</option>
                  <option value="Neutral">Neutral</option>
                  <option value="Cautious">Cautious</option>
                  <option value="Negative">Negative</option>
                  <option value="RAW">Raw / Unanalyzed</option>
                </select>
                <select
                  aria-label="Filter by source"
                  value={sourceFilter}
                  onChange={(event) => setSourceFilter(event.target.value)}
                  className={filterSelectClasses}
                >
                  <option value="ALL">All sources</option>
                  <option value="manual">Manual Transcript</option>
                  <option value="hubspot">All HubSpot</option>
                  <option value="hubspot_meeting">HubSpot Meeting</option>
                  <option value="hubspot_call">HubSpot Call</option>
                  <option value="hubspot_note">HubSpot Note</option>
                </select>
              </div>
              </div>
            </div>

            {listError ? (
              <p
                role="alert"
                className="rounded-xl border border-[#935073]/30 bg-[#EADBE7]/60 px-3 py-2 text-xs text-[#502D55]"
              >
                {listError}
              </p>
            ) : listLoading ? (
              <p className="flex items-center gap-2 py-6 text-sm text-[#765F76]">
                <LoaderCircle size={16} className="animate-spin text-[#935073]" />
                Loading conversations…
              </p>
            ) : filteredConversations.length === 0 ? (
              <div className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/70 p-4 text-sm text-[#765F76]">
                {conversations.length === 0 ? (
                  "No conversations saved yet. Analyze a transcript or pull HubSpot engagements above."
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>No conversations match your current filters.</span>
                    <button
                      type="button"
                      onClick={() => {
                        setListSearch("");
                        setSentimentFilter("ALL");
                        setSourceFilter("ALL");
                      }}
                      className="rounded-lg border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 py-1 text-xs font-medium text-[#502D55] hover:bg-[#F0E5ED]"
                    >
                      Clear filters
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div
                ref={savedScrollRef}
                data-testid="saved-conversations-scroll"
                className="vd-scrollbar min-h-0 max-h-[280px] space-y-2 overflow-y-auto overflow-x-hidden overscroll-contain pr-1 sm:max-h-[300px] xl:max-h-[320px]"
              >
                {filteredConversations.map((conversation) => {
                  const active = selectedConversation?.id === conversation.id;
                  const sentiment =
                    conversation.intelligence?.overall_sentiment;
                  return (
                    <button
                      key={conversation.id}
                      type="button"
                      onClick={() => void openConversation(conversation.id)}
                      className={`w-full rounded-xl border p-3.5 text-left transition ${
                        active
                          ? "border-[#935073] bg-[#EADBE7]/45 shadow-[0_2px_10px_-6px_rgba(80,45,85,0.22)]"
                          : "border-[#E9DCD5] bg-[#FFFCF7] hover:bg-[#F0E5ED]/65"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="line-clamp-1 text-sm font-semibold text-[#2B1D2B]">
                          {conversation.title}
                        </span>
                        {sentiment ? (
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              sentimentStyles[sentiment] ??
                              "border border-[#E9DCD5] bg-[#F8F4E9] text-[#765F76]"
                            }`}
                          >
                            {sentiment}
                          </span>
                        ) : (
                          <span className="shrink-0 rounded-full border border-[#E9DCD5] bg-[#F8F4E9] px-2.5 py-0.5 text-[11px] font-medium text-[#765F76]">
                            Raw
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#765F76]">
                        <span>
                          {sourceLabels[conversation.source_type] ??
                            conversation.source_type}
                        </span>
                        <span>·</span>
                        <span>
                          {conversation.action_items.length} action item(s)
                        </span>
                        <span>·</span>
                        <span>
                          {formatDateDDMMYYYY(
                            conversation.meeting_date ?? conversation.created_at,
                          )}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <section
          aria-label="Conversation analysis results panel"
          className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)] max-h-[78vh] sm:max-h-[75vh] xl:sticky xl:top-4 xl:h-[clamp(440px,calc(100vh-7.5rem),820px)]"
        >
          {detailLoading ? (
            <div className="flex items-center gap-2 p-5 py-12 text-sm text-[#765F76]">
              <LoaderCircle size={18} className="animate-spin text-[#935073]" />
              Loading conversation details…
            </div>
          ) : detailError ? (
            <div className="p-5">
              <p
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/60 p-3.5 text-sm text-[#502D55]"
              >
                <AlertCircle size={16} className="shrink-0 text-[#935073]" />
                {detailError}
              </p>
            </div>
          ) : !selectedConversation ? (
            <div className="m-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-[#E9DCD5] bg-[#F8F4E9]/55 px-6 py-16 text-center">
              <div className="rounded-2xl bg-[#EADBE7]/75 p-3 text-[#502D55]">
                <MessageSquare size={26} />
              </div>
              <p className="mt-3 text-sm font-semibold text-[#2B1D2B]">
                Select or analyze a conversation
              </p>
              <p className="mt-1 max-w-md text-xs leading-5 text-[#765F76]">
                Choose a saved conversation from the list or analyze a new
                meeting transcript to review AI summaries, intelligence signals,
                and trackable action items.
              </p>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="shrink-0 border-b border-[#E9DCD5] bg-[#FFFCF7] px-5 pt-5 pb-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="break-words text-lg font-semibold text-[#2B1D2B]">
                      {selectedConversation.title}
                    </h3>
                    <p className="mt-1 text-xs text-[#765F76]">
                      {sourceLabels[selectedConversation.source_type] ??
                        selectedConversation.source_type}
                      {selectedConversation.company_id &&
                        companyNameMap.get(selectedConversation.company_id) &&
                        ` · ${companyNameMap.get(selectedConversation.company_id)}`}
                      {selectedConversation.lead_id &&
                        leadNameMap.get(selectedConversation.lead_id) &&
                        ` · ${leadNameMap.get(selectedConversation.lead_id)}`}
                      {" · "}
                      {formatDateTimeDDMMYYYY(
                        selectedConversation.meeting_date ??
                          selectedConversation.created_at,
                      )}
                    </p>
                  </div>
                  {selectedConversation.intelligence && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        title="Sentiment classification with model-estimated confidence score (not a guarantee of accuracy)"
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          sentimentStyles[
                            selectedConversation.intelligence.overall_sentiment
                          ] ?? "border border-[#E9DCD5] bg-[#F8F4E9] text-[#765F76]"
                        }`}
                      >
                        Sentiment:{" "}
                        {selectedConversation.intelligence.overall_sentiment}
                        {selectedConversation.intelligence.sentiment_confidence !=
                          null &&
                          ` · Est. ${Math.round(
                            selectedConversation.intelligence
                              .sentiment_confidence * 100,
                          )}%`}
                      </span>
                      <span className="rounded-full border border-[#E9DCD5] bg-[#EADBE7]/75 px-3 py-1 text-xs font-semibold text-[#502D55]">
                        Interest:{" "}
                        {selectedConversation.intelligence.interest_level ??
                          selectedConversation.intelligence.engagement_level}
                      </span>
                      <span className="rounded-full bg-[#502D55] px-3 py-1 text-xs font-semibold text-white">
                        Engagement:{" "}
                        {selectedConversation.intelligence.engagement_level}
                      </span>
                      {selectedConversation.intelligence.sentiment_confidence ==
                        null && (
                        <button
                          type="button"
                          disabled={
                            inPlaceAnalyzingId === selectedConversation.id
                          }
                          onClick={() =>
                            void handleAnalyzeExistingInPlace(
                              selectedConversation.id,
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-[#935073]/35 bg-[#FFFCF7] px-2.5 py-1 text-[11px] font-semibold text-[#935073] transition hover:bg-[#F0E5ED] disabled:opacity-50"
                        >
                          {inPlaceAnalyzingId === selectedConversation.id ? (
                            <LoaderCircle size={11} className="animate-spin" />
                          ) : (
                            <Sparkles size={11} />
                          )}
                          Enrich Sentiment
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {inPlaceAnalyzeError && (
                  <p
                    role="alert"
                    className="mt-3 flex items-center gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/60 px-3.5 py-2.5 text-xs text-[#502D55]"
                  >
                    <AlertCircle size={15} className="shrink-0 text-[#935073]" />
                    {inPlaceAnalyzeError}
                  </p>
                )}
              </div>

              <div
                ref={analysisScrollRef}
                data-testid="conversation-analysis-scroll"
                className="vd-scrollbar min-h-0 flex-1 space-y-5 overflow-y-auto overflow-x-hidden overscroll-contain px-5 py-4"
              >

              {selectedConversation.summary &&
              selectedConversation.intelligence ? (
                <>
                  <div className="space-y-3 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/75 p-4">
                    <h4 className="text-sm font-semibold text-[#502D55]">
                      Meeting summary
                    </h4>
                    <p className="text-sm leading-6 text-[#2B1D2B]">
                      {selectedConversation.summary.executive_summary}
                    </p>
                    <div className="grid grid-cols-1 gap-4 pt-1 md:grid-cols-3">
                      <BulletSection
                        title="Key points"
                        items={selectedConversation.summary.key_points}
                      />
                      <BulletSection
                        title="Key decisions"
                        items={selectedConversation.summary.decisions_made}
                      />
                      <BulletSection
                        title="Participant takeaways"
                        items={
                          selectedConversation.summary.participant_takeaways
                        }
                      />
                    </div>
                  </div>

                  {/* Customer Sentiment & Interest Insights */}
                  {(selectedConversation.intelligence.sentiment_explanation ||
                    selectedConversation.intelligence.interest_explanation ||
                    (selectedConversation.intelligence.sentiment_evidence
                      ?.length ?? 0) > 0 ||
                    (selectedConversation.intelligence.satisfaction_indicators
                      ?.length ?? 0) > 0 ||
                    (selectedConversation.intelligence.hesitation_indicators
                      ?.length ?? 0) > 0 ||
                    (selectedConversation.intelligence
                      .concerns_and_expectations?.length ?? 0) > 0) && (
                    <div className="space-y-3 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-[#502D55]">
                          Customer sentiment &amp; interest insights
                        </h4>
                        {selectedConversation.intelligence
                          .sentiment_confidence != null && (
                          <span className="text-[11px] text-[#765F76]">
                            Est. confidence:{" "}
                            <strong>
                              {Math.round(
                                selectedConversation.intelligence
                                  .sentiment_confidence * 100,
                              )}
                              %
                            </strong>{" "}
                            (AI estimate)
                          </span>
                        )}
                      </div>

                      {selectedConversation.intelligence
                        .sentiment_explanation && (
                        <p className="text-xs leading-5 text-[#2B1D2B]">
                          <strong className="text-[#502D55]">
                            Sentiment rationale:
                          </strong>{" "}
                          {
                            selectedConversation.intelligence
                              .sentiment_explanation
                          }
                        </p>
                      )}
                      {selectedConversation.intelligence
                        .interest_explanation && (
                        <p className="text-xs leading-5 text-[#2B1D2B]">
                          <strong className="text-[#502D55]">
                            Interest signal:
                          </strong>{" "}
                          {
                            selectedConversation.intelligence
                              .interest_explanation
                          }
                        </p>
                      )}

                      {(selectedConversation.intelligence.sentiment_evidence
                        ?.length ?? 0) > 0 && (
                        <div className="space-y-1.5 rounded-xl bg-[#F8F4E9]/80 p-3">
                          <h5 className="text-[11px] font-semibold uppercase tracking-wide text-[#765F76]">
                            Transcript evidence
                          </h5>
                          <ul className="space-y-1.5">
                            {selectedConversation.intelligence.sentiment_evidence?.map(
                              (quote, idx) => (
                                <li
                                  key={`ev-${idx}-${quote}`}
                                  className="border-l-2 border-[#935073] pl-2.5 text-xs italic text-[#2B1D2B]"
                                >
                                  &ldquo;{quote}&rdquo;
                                </li>
                              ),
                            )}
                          </ul>
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-4 pt-1 md:grid-cols-3">
                        <BulletSection
                          title="Satisfaction indicators"
                          items={
                            selectedConversation.intelligence
                              .satisfaction_indicators ?? []
                          }
                          emptyLabel="None explicitly stated."
                        />
                        <BulletSection
                          title="Hesitation indicators"
                          items={
                            selectedConversation.intelligence
                              .hesitation_indicators ?? []
                          }
                          emptyLabel="None explicitly stated."
                        />
                        <BulletSection
                          title="Concerns & expectations"
                          items={
                            selectedConversation.intelligence
                              .concerns_and_expectations ?? []
                          }
                          emptyLabel="None explicitly stated."
                        />
                      </div>
                    </div>
                  )}

                  <div className="space-y-3">
                    <h4 className="text-sm font-semibold text-[#502D55]">
                      Conversation intelligence
                    </h4>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#FFFCF7] p-3.5">
                        <BulletSection
                          title="Topics discussed"
                          items={selectedConversation.intelligence.key_topics}
                        />
                      </div>
                      <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#FFFCF7] p-3.5">
                        <BulletSection
                          title="Buying signals"
                          items={selectedConversation.intelligence.buying_signals}
                        />
                      </div>
                      <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#FFFCF7] p-3.5">
                        <BulletSection
                          title="Objections & risks"
                          items={
                            selectedConversation.intelligence.objections_or_risks
                          }
                        />
                      </div>
                      <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#FFFCF7] p-3.5">
                        <BulletSection
                          title="Pain points"
                          items={selectedConversation.intelligence.pain_points}
                        />
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/45 p-4">
                      <BulletSection
                        title="Recommended next-step strategy"
                        items={
                          selectedConversation.intelligence
                            .recommended_next_steps
                        }
                      />
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex flex-col gap-2.5 rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/45 p-3.5 text-sm text-[#502D55] sm:flex-row sm:items-center sm:justify-between">
                  <span>
                    This HubSpot engagement has not been analyzed with Gemini
                    yet.
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={inPlaceAnalyzingId === selectedConversation.id}
                      onClick={() =>
                        void handleAnalyzeExistingInPlace(
                          selectedConversation.id,
                        )
                      }
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#502D55] px-3.5 py-2 text-xs font-medium text-white shadow-xs transition hover:bg-[#935073] disabled:opacity-50"
                    >
                      {inPlaceAnalyzingId === selectedConversation.id ? (
                        <LoaderCircle size={13} className="animate-spin" />
                      ) : (
                        <Sparkles size={13} />
                      )}
                      Analyze In Place
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        loadConversationIntoAnalyzer(selectedConversation)
                      }
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-2 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED]"
                    >
                      Load into Analyzer
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-3 border-t border-[#E9DCD5] pt-4">
                <div className="flex items-center gap-2">
                  <ClipboardList size={16} className="text-[#935073]" />
                  <h4 className="text-sm font-semibold text-[#2B1D2B]">
                    Action items ({selectedConversation.action_items.length})
                  </h4>
                </div>
                {selectedConversation.action_items.length === 0 ? (
                  <p className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/60 p-3 text-sm text-[#765F76]">
                    No action items recorded for this conversation.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {selectedConversation.action_items.map((item) => (
                      <ActionItemRow
                        key={item.id}
                        item={item}
                        onUpdated={handleActionItemUpdated}
                      />
                    ))}
                  </div>
                )}
              </div>

              {(selectedConversation.attachments?.length ?? 0) > 0 && (
                <div className="space-y-2 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/70 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#502D55]">
                      <Paperclip size={13} className="text-[#935073]" />
                      Attachments ({selectedConversation.attachments?.length ?? 0})
                    </h4>
                  </div>
                  {attachmentDownloadError && (
                    <p
                      role="alert"
                      className="text-xs font-medium text-[#935073]"
                    >
                      {attachmentDownloadError}
                    </p>
                  )}
                  <div className="space-y-1.5">
                    {selectedConversation.attachments?.map((att) => (
                      <div
                        key={att.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#EADBE7]/75 px-2 py-0.5 text-[10px] font-semibold uppercase text-[#502D55]">
                            <AttachmentCategoryIcon
                              category={att.category}
                              size={11}
                            />
                            {att.category}
                          </span>
                          <span className="truncate font-semibold text-[#2B1D2B]">
                            {att.original_filename}
                          </span>
                          <span className="shrink-0 text-[11px] text-[#765F76]">
                            ({formatAttachmentSize(att.size_bytes)})
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={downloadingAttachmentId === att.id}
                          onClick={() =>
                            void handleDownloadSavedAttachment(att)
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E9DCD5] bg-[#F8F4E9] px-2.5 py-1 text-[11px] font-semibold text-[#502D55] transition hover:bg-[#F0E5ED] disabled:opacity-50"
                        >
                          {downloadingAttachmentId === att.id ? (
                            <LoaderCircle size={12} className="animate-spin" />
                          ) : (
                            <Download size={12} />
                          )}
                          Download
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <details className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/75 p-3.5">
                <summary className="cursor-pointer text-xs font-semibold text-[#502D55]">
                  View source transcript
                </summary>
                <p className="mt-2.5 whitespace-pre-wrap break-words text-xs leading-5 text-[#2B1D2B]">
                  {selectedConversation.transcript_text}
                </p>
              </details>
              </div>
            </div>
          )}
        </section>
      </div>

      <ConversationAttachmentModal
        open={attachModalOpen}
        items={attachments}
        onClose={() => setAttachModalOpen(false)}
        onUploadFiles={handleUploadAttachments}
        onRetryItem={handleRetryAttachment}
        onRemoveItem={handleRemoveAttachment}
      />
    </div>
  );
}
