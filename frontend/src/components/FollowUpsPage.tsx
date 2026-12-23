import {
  AlertTriangle,
  Ban,
  Calendar as CalendarIcon,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  List,
  LoaderCircle,
  Mail,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  createFollowUp,
  deleteFollowUp,
  getFollowUpSuggestion,
  getFollowUps,
  localIsoDate,
  toDateTimeLocalInputValue,
  updateFollowUp,
} from "../services/followUpService";
import type {
  FollowUpChannel,
  FollowUpItem,
  FollowUpPriority,
  FollowUpSource,
  FollowUpStateFilter,
  FollowUpSuggestion,
  FollowUpSummaryCounts,
} from "../services/followUpService";
import type { Lead } from "../services/leadService";
import type { Company } from "../services/platformService";
import LeadSelect from "./LeadSelect";

interface FollowUpsPageProps {
  leads: Lead[];
  companies: Company[];
  selectedCompanyId: string;
  searchQuery?: string;
  preselectedLeadId?: string;
  onClearPreselectedLead?: () => void;
  onWorkspaceMutated: () => Promise<void> | void;
}

const emptySummary: FollowUpSummaryCounts = {
  total_count: 0,
  pending_count: 0,
  due_today_count: 0,
  overdue_count: 0,
  completed_count: 0,
  cancelled_count: 0,
};

const fieldClasses =
  "violet-dusk-input w-full rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-2.5 text-sm text-[#2B1D2B] outline-none placeholder:text-[#765F76] focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]";

const CHANNEL_OPTIONS: { value: FollowUpChannel; label: string }[] = [
  { value: "CALL", label: "Phone Call" },
  { value: "EMAIL", label: "Email" },
  { value: "MEETING", label: "Meeting" },
  { value: "TASK", label: "Task" },
  { value: "OTHER", label: "Other" },
];

const PRIORITY_BADGE_CLASSES: Record<FollowUpPriority, string> = {
  HIGH: "bg-[#935073]/15 text-[#935073] border border-[#935073]/30",
  MEDIUM: "bg-[#F6DBC0]/80 text-[#502D55] border border-[#E9DCD5]",
  LOW: "bg-[#EADBE7]/60 text-[#765F76] border border-[#E9DCD5]",
};

function ChannelIcon({ channel }: { channel: string }) {
  if (channel === "EMAIL") return <Mail size={14} className="shrink-0" />;
  if (channel === "MEETING") return <Users size={14} className="shrink-0" />;
  if (channel === "CALL") return <Phone size={14} className="shrink-0" />;
  return <Clock size={14} className="shrink-0" />;
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function defaultTomorrowMorningInput(targetDayIso?: string): string {
  const base = targetDayIso ? new Date(`${targetDayIso}T10:00:00`) : new Date();
  if (!targetDayIso) {
    base.setDate(base.getDate() + 1);
    base.setHours(10, 0, 0, 0);
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}T${pad(base.getHours())}:${pad(base.getMinutes())}`;
}

export default function FollowUpsPage({
  leads,
  selectedCompanyId,
  searchQuery = "",
  preselectedLeadId = "",
  onClearPreselectedLead,
  onWorkspaceMutated,
}: FollowUpsPageProps) {
  const [items, setItems] = useState<FollowUpItem[]>([]);
  const [summary, setSummary] = useState<FollowUpSummaryCounts>(emptySummary);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [viewMode, setViewMode] = useState<"queue" | "calendar">("queue");
  const [stateFilter, setStateFilter] = useState<FollowUpStateFilter>("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("ALL");

  // Calendar state
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState(() => localIsoDate());

  // Schedule / Edit modal state
  const [modalOpen, setModalOpen] = useState(() => Boolean(preselectedLeadId));
  const [editingItem, setEditingItem] = useState<FollowUpItem | null>(null);
  const [formLeadId, setFormLeadId] = useState(() => preselectedLeadId);
  const [formTitle, setFormTitle] = useState(() => {
    if (!preselectedLeadId) return "";
    const match = leads.find((lead) => lead.id === preselectedLeadId);
    return match ? `Follow up with ${match.first_name} ${match.last_name}`.trim() : "";
  });
  const [formChannel, setFormChannel] = useState<FollowUpChannel>("CALL");
  const [formPriority, setFormPriority] = useState<FollowUpPriority>("MEDIUM");
  const [formScheduledAt, setFormScheduledAt] = useState(() =>
    defaultTomorrowMorningInput(),
  );
  const [formNotes, setFormNotes] = useState("");
  const [formSource, setFormSource] = useState<FollowUpSource>("manual");
  const [suggestion, setSuggestion] = useState<FollowUpSuggestion | null>(null);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await getFollowUps({
        company_id: selectedCompanyId || undefined,
      });
      setItems(response.items);
      setSummary(response.summary);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load follow-up schedule.",
      );
    } finally {
      setLoading(false);
    }
  }, [selectedCompanyId]);

  useEffect(() => {
    void Promise.resolve().then(() => {
      void loadData();
    });
  }, [loadData]);

  function closeModal() {
    setModalOpen(false);
    onClearPreselectedLead?.();
  }

  function openCreateModal(targetDayIso?: string) {
    setEditingItem(null);
    const defaultLead = leads[0];
    setFormLeadId(defaultLead?.id ?? "");
    setFormTitle(
      defaultLead
        ? `Follow up with ${defaultLead.first_name} ${defaultLead.last_name}`.trim()
        : "",
    );
    setFormChannel("CALL");
    setFormPriority("MEDIUM");
    setFormScheduledAt(defaultTomorrowMorningInput(targetDayIso));
    setFormNotes("");
    setFormSource("manual");
    setSuggestion(null);
    setFormError("");
    setNotice("");
    setModalOpen(true);
  }

  function openEditModal(item: FollowUpItem) {
    setEditingItem(item);
    setFormLeadId(item.lead_id);
    setFormTitle(item.title);
    setFormChannel(item.channel);
    setFormPriority(item.priority);
    setFormScheduledAt(toDateTimeLocalInputValue(item.scheduled_at));
    setFormNotes(item.notes ?? "");
    setFormSource("manual");
    setSuggestion(null);
    setFormError("");
    setNotice("");
    setModalOpen(true);
  }

  async function handleSuggestBestTime() {
    if (!formLeadId) {
      setFormError("Select a lead first to generate a smart follow-up suggestion.");
      return;
    }
    setSuggestLoading(true);
    setFormError("");
    try {
      const result = await getFollowUpSuggestion(formLeadId);
      setSuggestion(result);
      setFormTitle(result.suggested_title);
      setFormChannel(result.suggested_channel);
      setFormPriority(result.suggested_priority);
      setFormScheduledAt(toDateTimeLocalInputValue(result.suggested_at));
      setFormNotes((prev) => prev.trim() || result.reason);
      setFormSource("ai_suggested");
    } catch (suggestError) {
      setFormError(
        suggestError instanceof Error
          ? suggestError.message
          : "Unable to calculate follow-up suggestion.",
      );
    } finally {
      setSuggestLoading(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!formLeadId) {
      setFormError("Please select a lead.");
      return;
    }
    if (formTitle.trim().length < 2) {
      setFormError("Title must be at least 2 characters.");
      return;
    }
    const parsedDate = new Date(formScheduledAt);
    if (!formScheduledAt || Number.isNaN(parsedDate.getTime())) {
      setFormError("Please select a valid follow-up date and time.");
      return;
    }

    setSaving(true);
    setFormError("");
    try {
      const isoScheduled = parsedDate.toISOString();
      if (editingItem) {
        await updateFollowUp(editingItem.id, {
          title: formTitle.trim(),
          channel: formChannel,
          priority: formPriority,
          scheduled_at: isoScheduled,
          notes: formNotes.trim() || null,
        });
        setNotice(`Updated follow-up "${formTitle.trim()}".`);
      } else {
        await createFollowUp({
          lead_id: formLeadId,
          title: formTitle.trim(),
          channel: formChannel,
          priority: formPriority,
          scheduled_at: isoScheduled,
          notes: formNotes.trim() || null,
          source: formSource,
        });
        setNotice(`Scheduled follow-up "${formTitle.trim()}".`);
      }
      closeModal();
      await loadData();
      await onWorkspaceMutated();
    } catch (saveError) {
      setFormError(
        saveError instanceof Error
          ? saveError.message
          : "Unable to save follow-up.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(
    item: FollowUpItem,
    nextStatus: "COMPLETED" | "CANCELLED" | "PENDING",
  ) {
    setBusyId(item.id);
    setError("");
    setNotice("");
    try {
      await updateFollowUp(item.id, { status: nextStatus });
      setNotice(
        nextStatus === "COMPLETED"
          ? `Marked "${item.title}" as completed.`
          : nextStatus === "CANCELLED"
            ? `Cancelled "${item.title}".`
            : `Reopened "${item.title}".`,
      );
      await loadData();
      await onWorkspaceMutated();
    } catch (statusError) {
      setError(
        statusError instanceof Error
          ? statusError.message
          : "Unable to update follow-up status.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(item: FollowUpItem) {
    setBusyId(item.id);
    setError("");
    setNotice("");
    try {
      await deleteFollowUp(item.id);
      setNotice(`Removed "${item.title}".`);
      await loadData();
      await onWorkspaceMutated();
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Unable to delete follow-up.",
      );
    } finally {
      setBusyId(null);
    }
  }

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (stateFilter === "pending" && item.status !== "PENDING") return false;
      if (stateFilter === "due_today" && !item.is_due_today) return false;
      if (
        stateFilter === "upcoming" &&
        (item.status !== "PENDING" || item.is_overdue)
      ) {
        return false;
      }
      if (stateFilter === "overdue" && !item.is_overdue) return false;
      if (stateFilter === "completed" && item.status !== "COMPLETED")
        return false;
      if (stateFilter === "cancelled" && item.status !== "CANCELLED")
        return false;
      if (priorityFilter !== "ALL" && item.priority !== priorityFilter)
        return false;
      if (!q) return true;
      return [
        item.title,
        item.lead_name,
        item.lead_email,
        item.company_name,
        item.channel,
        item.notes ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [items, priorityFilter, searchQuery, stateFilter]);

  const itemsByLocalDay = useMemo(() => {
    const map = new Map<string, FollowUpItem[]>();
    for (const item of filteredItems) {
      const dayKey = localIsoDate(new Date(item.scheduled_at));
      const existing = map.get(dayKey);
      if (existing) existing.push(item);
      else map.set(dayKey, [item]);
    }
    return map;
  }, [filteredItems]);

  const calendarDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const startOffset = firstOfMonth.getDay();
    const gridStart = new Date(year, month, 1 - startOffset);
    const cells: { iso: string; dayNum: number; inMonth: boolean }[] = [];
    for (let i = 0; i < 42; i += 1) {
      const d = new Date(
        gridStart.getFullYear(),
        gridStart.getMonth(),
        gridStart.getDate() + i,
      );
      cells.push({
        iso: localIsoDate(d),
        dayNum: d.getDate(),
        inMonth: d.getMonth() === month,
      });
    }
    return cells;
  }, [calendarMonth]);

  const selectedDayItems = itemsByLocalDay.get(selectedDay) ?? [];
  const todayIso = localIsoDate();

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[#2B1D2B]">
            <CalendarClock size={22} className="text-[#935073]" />
            Smart Follow-up Scheduler
          </h2>
          <p className="mt-1 text-sm text-[#765F76]">
            Schedule lead touchpoints, get status-aware timing suggestions, and track overdue follow-ups.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] p-1">
            <button
              type="button"
              onClick={() => setViewMode("queue")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                viewMode === "queue"
                  ? "bg-[#502D55] text-white"
                  : "text-[#765F76] hover:text-[#2B1D2B]"
              }`}
            >
              <List size={14} />
              Queue
            </button>
            <button
              type="button"
              onClick={() => setViewMode("calendar")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                viewMode === "calendar"
                  ? "bg-[#502D55] text-white"
                  : "text-[#765F76] hover:text-[#2B1D2B]"
              }`}
            >
              <CalendarIcon size={14} />
              Calendar
            </button>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            aria-label="Refresh follow-ups"
            className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 text-xs font-semibold text-[#502D55] transition hover:bg-[#F0E5ED] disabled:opacity-50"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
          </button>
          <button
            type="button"
            onClick={() => openCreateModal()}
            disabled={leads.length === 0}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#935073] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#502D55] disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
          >
            <Plus size={16} />
            Schedule Follow-up
          </button>
        </div>
      </div>

      {/* Summary KPI Filter Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          {
            id: "pending" as FollowUpStateFilter,
            label: "Pending",
            count: summary.pending_count,
            accent: "text-[#502D55]",
            badge: "Active queue",
          },
          {
            id: "due_today" as FollowUpStateFilter,
            label: "Due Today",
            count: summary.due_today_count,
            accent: "text-[#935073]",
            badge: "Today's schedule",
          },
          {
            id: "overdue" as FollowUpStateFilter,
            label: "Overdue",
            count: summary.overdue_count,
            accent: summary.overdue_count > 0 ? "text-rose-700" : "text-[#765F76]",
            badge: summary.overdue_count > 0 ? "Needs attention" : "All on track",
          },
          {
            id: "completed" as FollowUpStateFilter,
            label: "Completed",
            count: summary.completed_count,
            accent: "text-emerald-700",
            badge: "Finished touchpoints",
          },
        ].map((card) => {
          const active = stateFilter === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() =>
                setStateFilter((prev) => (prev === card.id ? "all" : card.id))
              }
              className={`rounded-2xl border p-4 text-left transition ${
                active
                  ? "border-[#935073] bg-[#EADBE7]/55 shadow-sm"
                  : "border-[#E9DCD5] bg-[#FFFCF7] hover:border-[#935073]/60"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#765F76]">
                  {card.label}
                </span>
                <span className="max-w-full truncate rounded-full bg-[#F8F4E9] px-2 py-0.5 text-[10px] font-medium text-[#765F76]">
                  {card.badge}
                </span>
              </div>
              <p className={`mt-2 text-2xl font-bold ${card.accent}`}>{card.count}</p>
            </button>
          );
        })}
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900"
        >
          <span>{notice}</span>
          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={() => setNotice("")}
            className="text-emerald-700 hover:text-emerald-950"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800"
        >
          {error}
        </p>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-3.5 shadow-[0_6px_22px_-16px_rgba(80,45,85,0.2)]">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "all", label: `All (${summary.total_count})` },
              { id: "pending", label: `Pending (${summary.pending_count})` },
              { id: "due_today", label: `Due Today (${summary.due_today_count})` },
              { id: "overdue", label: `Overdue (${summary.overdue_count})` },
              { id: "completed", label: `Completed (${summary.completed_count})` },
              { id: "cancelled", label: `Cancelled (${summary.cancelled_count})` },
            ] as { id: FollowUpStateFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStateFilter(tab.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                stateFilter === tab.id
                  ? "bg-[#502D55] text-white"
                  : "bg-[#F8F4E9] text-[#765F76] hover:bg-[#F0E5ED] hover:text-[#502D55]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 text-xs font-medium text-[#765F76]">
            Priority:
            <select
              value={priorityFilter}
              onChange={(event) => setPriorityFilter(event.target.value)}
              className="violet-dusk-input rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/60 px-2.5 py-1.5 text-xs font-semibold text-[#2B1D2B] outline-none focus:border-[#935073]"
            >
              <option value="ALL">All priorities</option>
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
            </select>
          </label>
        </div>
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] py-16 text-sm text-[#765F76]">
          <LoaderCircle size={18} className="animate-spin text-[#935073]" />
          Loading follow-up schedule…
        </div>
      ) : viewMode === "calendar" ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.45fr_1fr]">
          {/* Monthly Calendar Grid */}
          <section className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-4 shadow-[0_8px_24px_-18px_rgba(80,45,85,0.22)] sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#2B1D2B]">
                {calendarMonth.toLocaleString(undefined, {
                  month: "long",
                  year: "numeric",
                })}
              </h3>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() =>
                    setCalendarMonth(
                      (prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1),
                    )
                  }
                  className="rounded-lg border border-[#E9DCD5] bg-[#F8F4E9] p-1.5 text-[#502D55] transition hover:bg-[#F0E5ED]"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    setCalendarMonth(new Date(now.getFullYear(), now.getMonth(), 1));
                    setSelectedDay(localIsoDate(now));
                  }}
                  className="rounded-lg border border-[#E9DCD5] bg-[#F8F4E9] px-2.5 py-1 text-xs font-semibold text-[#502D55] transition hover:bg-[#F0E5ED]"
                >
                  Today
                </button>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() =>
                    setCalendarMonth(
                      (prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1),
                    )
                  }
                  className="rounded-lg border border-[#E9DCD5] bg-[#F8F4E9] p-1.5 text-[#502D55] transition hover:bg-[#F0E5ED]"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase tracking-wide text-[#765F76]">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
                <div key={day} className="py-1.5">
                  {day}
                </div>
              ))}
            </div>

            <div className="mt-1 grid grid-cols-7 gap-1">
              {calendarDays.map((cell) => {
                const dayItems = itemsByLocalDay.get(cell.iso) ?? [];
                const overdueCnt = dayItems.filter((i) => i.is_overdue).length;
                const pendingCnt = dayItems.filter(
                  (i) => i.status === "PENDING" && !i.is_overdue,
                ).length;
                const completedCnt = dayItems.filter(
                  (i) => i.status === "COMPLETED",
                ).length;
                const isSelected = selectedDay === cell.iso;
                const isToday = todayIso === cell.iso;

                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => setSelectedDay(cell.iso)}
                    className={`flex min-h-[3.5rem] flex-col items-start justify-between rounded-xl border p-1.5 text-left transition sm:min-h-[4.5rem] sm:p-2 ${
                      isSelected
                        ? "border-[#935073] bg-[#EADBE7]/55 ring-1 ring-[#935073]/30"
                        : cell.inMonth
                          ? "border-[#E9DCD5]/80 bg-[#F8F4E9]/40 hover:border-[#935073]/50 hover:bg-[#F0E5ED]/55"
                          : "border-transparent bg-transparent opacity-45 hover:opacity-75"
                    }`}
                  >
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${
                        isToday
                          ? "bg-[#502D55] text-white"
                          : "text-[#2B1D2B]"
                      }`}
                    >
                      {cell.dayNum}
                    </span>
                    {dayItems.length > 0 && (
                      <div className="mt-1 flex w-full flex-wrap gap-0.5">
                        {overdueCnt > 0 && (
                          <span className="rounded bg-rose-100 px-1 py-0.5 text-[9px] font-bold text-rose-800">
                            {overdueCnt}
                          </span>
                        )}
                        {pendingCnt > 0 && (
                          <span className="rounded bg-[#502D55] px-1 py-0.5 text-[9px] font-bold text-white">
                            {pendingCnt}
                          </span>
                        )}
                        {completedCnt > 0 && (
                          <span className="rounded bg-emerald-100 px-1 py-0.5 text-[9px] font-bold text-emerald-800">
                            {completedCnt}
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Selected Day Panel */}
          <section className="flex flex-col rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-4 shadow-[0_8px_24px_-18px_rgba(80,45,85,0.22)] sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#E9DCD5]/80 pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#2B1D2B]">
                  {new Date(`${selectedDay}T12:00:00`).toLocaleDateString(undefined, {
                    weekday: "long",
                    month: "short",
                    day: "numeric",
                  })}
                </h3>
                <p className="text-xs text-[#765F76]">
                  {selectedDayItems.length} follow-up(s)
                </p>
              </div>
              <button
                type="button"
                onClick={() => openCreateModal(selectedDay)}
                disabled={leads.length === 0}
                className="inline-flex items-center gap-1 rounded-xl bg-[#935073] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#502D55] disabled:opacity-50"
              >
                <Plus size={13} />
                Add
              </button>
            </div>

            {selectedDayItems.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#E9DCD5] bg-[#F8F4E9]/50 px-4 py-10 text-center">
                <CalendarClock size={22} className="text-[#935073]" />
                <p className="mt-2 text-sm font-medium text-[#2B1D2B]">
                  No follow-ups on this date
                </p>
                <p className="mt-1 text-xs text-[#765F76]">
                  Click Add to schedule a lead touchpoint on this day.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {selectedDayItems.map((item) => (
                  <FollowUpCard
                    key={item.id}
                    item={item}
                    compact
                    busy={busyId === item.id}
                    onComplete={() => void handleStatusChange(item, "COMPLETED")}
                    onReopen={() => void handleStatusChange(item, "PENDING")}
                    onCancel={() => void handleStatusChange(item, "CANCELLED")}
                    onEdit={() => openEditModal(item)}
                    onDelete={() => void handleDelete(item)}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#E9DCD5] bg-[#FFFCF7] px-6 py-14 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EADBE7]/75 text-[#502D55]">
            <CalendarClock size={22} />
          </div>
          <h3 className="mt-3 text-base font-semibold text-[#2B1D2B]">
            No follow-ups match the current filter
          </h3>
          <p className="mt-1 text-sm text-[#765F76]">
            {leads.length === 0
              ? "Add a lead first in Lead Management to schedule your first follow-up."
              : "Schedule a follow-up with date, time, channel, and smart timing suggestions."}
          </p>
          {leads.length > 0 && (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#935073] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#502D55]"
            >
              <Plus size={14} />
              Schedule Follow-up
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => (
            <FollowUpCard
              key={item.id}
              item={item}
              busy={busyId === item.id}
              onComplete={() => void handleStatusChange(item, "COMPLETED")}
              onReopen={() => void handleStatusChange(item, "PENDING")}
              onCancel={() => void handleStatusChange(item, "CANCELLED")}
              onEdit={() => openEditModal(item)}
              onDelete={() => void handleDelete(item)}
            />
          ))}
        </div>
      )}

      {/* Schedule / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2B1D2B]/45 p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) {
              closeModal();
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="followup-modal-title"
            className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] shadow-2xl"
          >
            <header className="flex shrink-0 items-center justify-between border-b border-[#E9DCD5] px-5 py-4">
              <div>
                <h2
                  id="followup-modal-title"
                  className="text-lg font-bold text-[#2B1D2B]"
                >
                  {editingItem ? "Reschedule & Edit Follow-up" : "Schedule Follow-up"}
                </h2>
                <p className="mt-0.5 text-xs text-[#765F76]">
                  Choose a lead, date/time, channel, or let SalesGenie suggest the best time.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close follow-up modal"
                onClick={() => !saving && closeModal()}
                className="rounded-xl p-2 text-[#765F76] transition hover:bg-[#F0E5ED] hover:text-[#502D55]"
              >
                <X size={18} />
              </button>
            </header>

            <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-5">
              {!editingItem && (
                <LeadSelect
                  leads={leads}
                  value={formLeadId}
                  onChange={(nextLeadId) => {
                    setFormLeadId(nextLeadId);
                    setSuggestion(null);
                    const matched = leads.find((l) => l.id === nextLeadId);
                    if (matched && !formTitle.trim()) {
                      setFormTitle(
                        `Follow up with ${matched.first_name} ${matched.last_name}`.trim(),
                      );
                    }
                  }}
                />
              )}

              {!editingItem && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/65 px-3.5 py-2.5">
                  <div className="text-xs text-[#502D55]">
                    <span className="font-semibold">Smart Scheduling:</span>{" "}
                    Analyze lead status, score & activity.
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSuggestBestTime()}
                    disabled={suggestLoading || !formLeadId}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#502D55] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#935073] disabled:opacity-50"
                  >
                    {suggestLoading ? (
                      <LoaderCircle size={13} className="animate-spin" />
                    ) : (
                      <Sparkles size={13} />
                    )}
                    Suggest Best Time
                  </button>
                </div>
              )}

              {suggestion && (
                <div className="rounded-xl border border-[#935073]/30 bg-[#EADBE7]/45 p-3 text-xs text-[#502D55]">
                  <p className="font-semibold">
                    Recommended: {formatDateTime(suggestion.suggested_at)} ({suggestion.suggested_channel} • {suggestion.suggested_priority} priority)
                  </p>
                  <p className="mt-1 leading-relaxed text-[#765F76]">
                    {suggestion.reason}
                  </p>
                </div>
              )}

              <div>
                <label className="mb-1 block text-sm font-medium text-[#2B1D2B]">
                  Follow-up Title *
                </label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(event) => setFormTitle(event.target.value)}
                  placeholder="e.g., Discovery call or Proposal review"
                  className={fieldClasses}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-medium text-[#2B1D2B]">
                    Date & Time *
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={formScheduledAt}
                    onChange={(event) => setFormScheduledAt(event.target.value)}
                    className={fieldClasses}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-[#2B1D2B]">
                    Channel
                  </label>
                  <select
                    value={formChannel}
                    onChange={(event) =>
                      setFormChannel(event.target.value as FollowUpChannel)
                    }
                    className={fieldClasses}
                  >
                    {CHANNEL_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-[#2B1D2B]">
                  Priority
                </label>
                <select
                  value={formPriority}
                  onChange={(event) =>
                    setFormPriority(event.target.value as FollowUpPriority)
                  }
                  className={fieldClasses}
                >
                  <option value="HIGH">High</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="LOW">Low</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-[#2B1D2B]">
                  Notes
                </label>
                <textarea
                  rows={3}
                  value={formNotes}
                  onChange={(event) => setFormNotes(event.target.value)}
                  placeholder="Agenda, context, or key questions for this follow-up..."
                  className={fieldClasses}
                />
              </div>

              {formError && (
                <p
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-800"
                >
                  {formError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E9DCD5] pt-3">
                <button
                  type="button"
                  onClick={() => closeModal()}
                  disabled={saving}
                  className="rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-4 py-2 text-xs font-semibold text-[#765F76] transition hover:bg-[#F0E5ED] hover:text-[#2B1D2B]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#935073] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#502D55] disabled:opacity-50"
                >
                  {saving && <LoaderCircle size={14} className="animate-spin" />}
                  {editingItem ? "Save Changes" : "Schedule Follow-up"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

function FollowUpCard({
  item,
  busy,
  compact = false,
  onComplete,
  onReopen,
  onCancel,
  onEdit,
  onDelete,
}: {
  item: FollowUpItem;
  busy: boolean;
  compact?: boolean;
  onComplete: () => void;
  onReopen: () => void;
  onCancel: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const statusPill =
    item.status === "COMPLETED"
      ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
      : item.status === "CANCELLED"
        ? "bg-[#F8F4E9] text-[#765F76] border border-[#E9DCD5]"
        : item.is_overdue
          ? "bg-rose-50 text-rose-800 border border-rose-200"
          : item.is_due_today
            ? "bg-[#F6DBC0] text-[#502D55] border border-[#E9DCD5]"
            : "bg-[#EADBE7]/75 text-[#502D55] border border-[#E9DCD5]";

  const statusText =
    item.status === "COMPLETED"
      ? "Completed"
      : item.status === "CANCELLED"
        ? "Cancelled"
        : item.is_overdue
          ? "Overdue"
          : item.is_due_today
            ? "Due Today"
            : "Scheduled";

  return (
    <article className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-4 shadow-[0_6px_22px_-18px_rgba(80,45,85,0.22)] transition hover:border-[#935073]/55">
      <div
        className={
          compact
            ? "flex flex-col gap-3"
            : "flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
        }
      >
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusPill}`}>
              {item.is_overdue && item.status === "PENDING" && (
                <AlertTriangle size={11} />
              )}
              {statusText}
            </span>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${PRIORITY_BADGE_CLASSES[item.priority]}`}>
              {item.priority}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#E9DCD5] bg-[#F8F4E9] px-2.5 py-0.5 text-[11px] font-medium text-[#502D55]">
              <ChannelIcon channel={item.channel} />
              {item.channel}
            </span>
            {item.source === "ai_suggested" || item.source === "coactive_agent" ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EADBE7]/70 px-2 py-0.5 text-[10px] font-semibold text-[#502D55]">
                <Sparkles size={10} />
                AI Suggested
              </span>
            ) : null}
          </div>

          <h4 className="text-sm font-bold text-[#2B1D2B]">{item.title}</h4>
          <p className="text-xs text-[#765F76]">
            <span className="font-semibold text-[#502D55]">{item.lead_name}</span>
            {" • "}
            {item.company_name} ({item.lead_status})
          </p>
          <p className="flex items-center gap-1.5 text-xs font-medium text-[#2B1D2B]">
            <CalendarIcon size={13} className="text-[#935073]" />
            <span>{formatDateTime(item.scheduled_at)}</span>
            {item.completed_at && (
              <span className="text-[#765F76]">
                • Completed {formatDateTime(item.completed_at)}
              </span>
            )}
          </p>
          {item.notes && (
            <p className="rounded-xl bg-[#F8F4E9]/70 px-3 py-2 text-xs leading-relaxed text-[#765F76]">
              {item.notes}
            </p>
          )}
        </div>

        <div
          className={
            compact
              ? "flex flex-wrap items-center gap-1.5 border-t border-[#E9DCD5]/60 pt-2.5"
              : "flex flex-wrap items-center gap-1.5 sm:shrink-0 sm:justify-end"
          }
        >
          {item.status === "PENDING" ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={onComplete}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[#502D55] px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#935073] disabled:opacity-50"
              >
                <CheckCircle2 size={13} />
                Complete
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onEdit}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 py-1.5 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED] disabled:opacity-50"
              >
                <Pencil size={13} />
                Reschedule
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onCancel}
                aria-label={`Cancel ${item.title}`}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 py-1.5 text-xs font-medium text-[#765F76] transition hover:bg-[#F0E5ED] disabled:opacity-50"
              >
                <Ban size={13} />
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={onReopen}
              className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 py-1.5 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED] disabled:opacity-50"
            >
              Reopen
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={onDelete}
            aria-label={`Delete ${item.title}`}
            className="inline-flex min-h-8 items-center justify-center rounded-lg border border-[#E9DCD5] bg-[#FFFCF7] p-1.5 text-[#935073] transition hover:bg-[#F6DBC0]/65 disabled:opacity-50"
          >
            {busy ? (
              <LoaderCircle size={13} className="animate-spin" />
            ) : (
              <Trash2 size={13} />
            )}
          </button>
        </div>
      </div>
    </article>
  );
}
