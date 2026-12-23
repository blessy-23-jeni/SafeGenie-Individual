import {
  Activity,
  ArrowRight,
  BarChart2,
  Building2,
  Calendar,
  ChevronRight,
  Clock,
  DollarSign,
  Filter,
  Info,
  Lightbulb,
  LoaderCircle,
  Mail,
  MessageSquare,
  Sparkles,
  Star,
  Target,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, Ref } from "react";
import { generateOutreachRecommendations } from "../services/aiService";
import type { Lead } from "../services/leadService";
import type { DashboardData } from "../services/platformService";
import SalesDashboardSection from "./SalesDashboardSection";

type DatePresetId = "all" | "this_month" | "this_quarter" | "this_year" | "custom";

function toIsoDate(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getPresetRange(preset: Exclude<DatePresetId, "custom">): {
  start: string;
  end: string;
} {
  if (preset === "all") return { start: "", end: "" };
  const today = new Date();
  const end = toIsoDate(today);
  if (preset === "this_month") {
    return {
      start: toIsoDate(new Date(today.getFullYear(), today.getMonth(), 1)),
      end,
    };
  }
  if (preset === "this_quarter") {
    const quarterStartMonth = Math.floor(today.getMonth() / 3) * 3;
    return {
      start: toIsoDate(new Date(today.getFullYear(), quarterStartMonth, 1)),
      end,
    };
  }
  return {
    start: toIsoDate(new Date(today.getFullYear(), 0, 1)),
    end,
  };
}

function detectDatePreset(startDate: string, endDate: string): DatePresetId {
  if (!startDate && !endDate) return "all";
  for (const preset of ["this_month", "this_quarter", "this_year"] as const) {
    const range = getPresetRange(preset);
    if (range.start === startDate && range.end === endDate) {
      return preset;
    }
  }
  return "custom";
}

interface DashboardPageProps {
  data: DashboardData | null;
  leads: Lead[];
  loading: boolean;
  error: string;
  searchQuery?: string;
  selectedCompanyName?: string;
  startDate?: string;
  endDate?: string;
  onChangeDateRange?: (startDate: string, endDate: string) => void;
  onRefreshDashboard?: () => void;
  onSelectCompany: (companyId: string) => void;
  onSelectStatus: (status: string) => void;
  onViewLead: (lead: Lead) => void;
  onOpenLeads?: () => void;
  onOpenInsights?: () => void;
  onOpenSalesPrediction?: () => void;
}

const statusPalette: Record<string, string> = {
  NEW: "#502D55",
  CONTACTED: "#935073",
  QUALIFIED: "#F6DBC0",
  PROPOSAL: "#7C4D87",
  NEGOTIATION: "#D9926A",
  CONVERTED: "#EADBE7",
};

const statusBadgeClasses: Record<string, string> = {
  NEW: "bg-[#EADBE7]/65 text-[#502D55]",
  CONTACTED: "bg-[#EADBE7] text-[#935073]",
  QUALIFIED: "bg-[#F6DBC0]/75 text-[#502D55]",
  PROPOSAL: "bg-[#E6DCF2] text-[#4C2A6A]",
  NEGOTIATION: "bg-[#FCE6D2] text-[#7D441B]",
  CONVERTED: "bg-[#935073] text-[#FFFCF7]",
};

const scoreBarColors: Record<string, string> = {
  "Hot (70-100)": "#502D55",
  "Warm (40-69)": "#935073",
  "Cold (0-39)": "#F6DBC0",
};

const companyBarPalette = [
  "#502D55",
  "#935073",
  "#F6DBC0",
  "#EADBE7",
  "#F2DFCF",
];

function formatStatusLabel(status: string): string {
  const lower = status.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

type MilestoneKpiKey = "conversion" | "pipeline" | "response" | "cycle";

function formatCompactCurrency(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(value);
}

function formatFullCurrency(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatDetailedHours(hours: number): string {
  const totalMinutes = Math.max(0, Math.round(hours * 60));
  const wholeHours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const hourUnit = wholeHours === 1 ? "hr" : "hrs";
  const minUnit = mins === 1 ? "min" : "mins";
  return `${wholeHours.toLocaleString()} ${hourUnit} ${mins} ${minUnit}`;
}

function formatDetailedDays(days: number): string {
  const totalHours = Math.max(0, Math.round(days * 24));
  const wholeDays = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  const dayUnit = wholeDays === 1 ? "day" : "days";
  const hourUnit = remHours === 1 ? "hour" : "hours";
  return `${wholeDays.toLocaleString()} ${dayUnit} ${remHours} ${hourUnit}`;
}

function dynamicKpiValueSizeClass(text: string): string {
  if (text.length > 18) return "text-base";
  if (text.length > 13) return "text-lg";
  if (text.length > 9) return "text-xl";
  return "text-2xl";
}

function DashboardCard({
  title,
  icon: Icon,
  actionLabel,
  onAction,
  subtitle,
  children,
  className = "",
  alignTop = false,
  equalHeight = true,
  cardRef,
}: {
  title: string;
  icon?: typeof Users;
  actionLabel?: string;
  onAction?: () => void;
  subtitle?: string;
  children: React.ReactNode;
  className?: string;
  alignTop?: boolean;
  equalHeight?: boolean;
  cardRef?: Ref<HTMLElement>;
}) {
  return (
    <section
      ref={cardRef}
      className={`flex ${equalHeight ? "h-full" : ""} min-h-0 min-w-0 flex-col ${
        alignTop ? "justify-start" : "justify-between"
      } overflow-hidden rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)] ${className}`}
    >
      <div className="mb-4 flex shrink-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {Icon && <Icon size={17} className="shrink-0 text-[#502D55]" />}
            <h3 className="truncate text-[15px] font-semibold text-[#2B1D2B]">
              {title}
            </h3>
          </div>
          {subtitle && (
            <p className="mt-0.5 text-xs text-[#765F76]">{subtitle}</p>
          )}
        </div>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[#935073] transition hover:text-[#502D55]"
          >
            <span>{actionLabel}</span>
            <ArrowRight size={13} />
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

function StatusDonutChart({
  data,
  onSelect,
}: {
  data: DashboardData["status_distribution"];
  onSelect: (status: string) => void;
}) {
  const total = data.reduce((sum, item) => sum + item.count, 0);
  let position = 0;
  const stops = data.map((item) => {
    const start = position;
    position += total ? (item.count / total) * 100 : 0;
    return `${statusPalette[item.status] ?? "#EADBE7"} ${start}% ${position}%`;
  });

  return (
    <div className="flex flex-col items-center justify-center gap-6 py-1 sm:flex-row sm:gap-10">
      <div
        aria-label={`Lead status distribution across ${total} leads`}
        className="relative h-40 w-40 shrink-0 rounded-full"
        style={{
          background:
            total > 0
              ? `conic-gradient(${stops.join(", ")})`
              : "conic-gradient(#EADBE7 0% 100%)",
        }}
      >
        <div className="absolute inset-7 flex flex-col items-center justify-center rounded-full bg-[#FFFCF7] shadow-inner">
          <span className="text-2xl font-bold text-[#2B1D2B]">{total}</span>
          <span className="text-[11px] font-medium text-[#765F76]">Total</span>
        </div>
      </div>

      <div className="w-full max-w-[230px] space-y-2.5">
        {data.length === 0 ? (
          <p className="text-sm text-[#765F76]">No lead status data yet.</p>
        ) : (
          data.map((item) => {
            const pct = total ? Math.round((item.count / total) * 100) : 0;
            return (
              <button
                key={item.status}
                type="button"
                onClick={() => onSelect(item.status)}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1 text-left text-xs transition hover:bg-[#F8F4E9]"
                title={`Filter leads by ${item.status}`}
              >
                <span className="flex items-center gap-2.5">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor: statusPalette[item.status] ?? "#EADBE7",
                    }}
                  />
                  <span className="font-medium text-[#2B1D2B]">
                    {formatStatusLabel(item.status)}
                  </span>
                </span>
                <span className="font-semibold text-[#765F76]">
                  {item.count}{" "}
                  <span className="font-medium text-[#2B1D2B]">({pct}%)</span>
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

function LeadsByCompanyColumnChart({
  data,
  onSelect,
}: {
  data: DashboardData["leads_by_company"];
  onSelect: (companyId: string) => void;
}) {
  const rows = data.slice(0, 5);
  if (rows.length === 0) {
    return (
      <p className="flex h-[176px] items-center justify-center text-sm text-[#765F76]">
        No matching company-linked leads yet.
      </p>
    );
  }

  const rawMax = Math.max(1, ...rows.map((item) => item.count));
  const topTick = Math.max(3, Math.ceil(rawMax / 3) * 3);
  const ticks = [topTick, Math.round((topTick * 2) / 3), Math.round(topTick / 3), 0];

  return (
    <div className="flex h-[180px] gap-3 pt-2">
      <div className="flex h-[136px] flex-col justify-between text-right text-[11px] font-medium text-[#765F76]">
        {ticks.map((tick, idx) => (
          <span key={`${tick}-${idx}`}>{tick}</span>
        ))}
      </div>

      <div className="relative flex flex-1 flex-col">
        <div className="pointer-events-none absolute inset-x-0 top-1.5 flex h-[128px] flex-col justify-between">
          {ticks.map((_, idx) => (
            <div
              key={idx}
              className="w-full border-b border-dashed border-[#E9DCD5]"
            />
          ))}
        </div>

        <div className="relative z-10 grid h-[136px] flex-1 grid-cols-5 items-end gap-3 px-2 pt-1.5">
          {rows.map((item, index) => {
            const heightPct = Math.max(8, Math.round((item.count / topTick) * 100));
            return (
              <button
                key={`${item.company_id}-${item.company_name}`}
                type="button"
                disabled={!item.company_id}
                onClick={() => item.company_id && onSelect(item.company_id)}
                title={`${item.company_name}: ${item.count} lead(s)`}
                className="group flex h-full flex-col items-center justify-end focus:outline-none disabled:cursor-default"
              >
                <span className="mb-1 text-[10px] font-semibold text-[#765F76] opacity-90 group-hover:text-[#502D55]">
                  {item.count}
                </span>
                <span
                  className="w-full max-w-[44px] rounded-t-xl transition-transform duration-150 group-hover:-translate-y-0.5"
                  style={{
                    height: `${heightPct}%`,
                    backgroundColor:
                      companyBarPalette[index % companyBarPalette.length],
                  }}
                />
              </button>
            );
          })}
        </div>

        <div className="mt-2 grid grid-cols-5 gap-2 px-1 text-center">
          {rows.map((item) => (
            <span
              key={`label-${item.company_id}-${item.company_name}`}
              title={item.company_name}
              className="truncate text-[11px] font-medium text-[#765F76]"
            >
              {item.company_name}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function ScoreDistributionBars({
  data,
}: {
  data: DashboardData["score_distribution"];
}) {
  const max = Math.max(1, ...data.map((item) => item.count));
  return (
    <div className="flex h-[136px] flex-col justify-center gap-3.5">
      {data.map((item) => (
        <div
          key={item.band}
          className="grid grid-cols-[78px_1fr_36px] items-center gap-2.5 text-xs"
        >
          <span className="font-medium text-[#2B1D2B]">
            {item.band.split(" ")[0]}
          </span>
          <div className="h-3 overflow-hidden rounded-full bg-[#EADBE7]/50">
            <div
              className="h-full rounded-full"
              style={{
                width: `${(item.count / max) * 100}%`,
                backgroundColor: scoreBarColors[item.band] ?? "#935073",
              }}
            />
          </div>
          <span className="text-right font-semibold text-[#765F76]">
            {item.count}
          </span>
        </div>
      ))}
    </div>
  );
}

function CreationTrendChart({
  data,
}: {
  data: DashboardData["lead_creation_trends"];
}) {
  if (data.length === 0) {
    return (
      <p className="flex h-[136px] items-center justify-center text-sm text-[#765F76]">
        No lead creation data for the last 30 days.
      </p>
    );
  }
  const max = Math.max(1, ...data.map((item) => item.count));
  const points = data.map((item, index) => {
    const x = data.length === 1 ? 50 : 8 + (index / (data.length - 1)) * 84;
    const y = 88 - (item.count / max) * 70;
    return `${x},${y}`;
  });
  return (
    <div className="h-[136px]">
      <svg
        viewBox="0 0 100 100"
        className="h-[108px] w-full"
        role="img"
        aria-label="Lead creation trend"
      >
        {[20, 45, 70, 92].map((y) => (
          <line
            key={y}
            x1="5"
            x2="95"
            y1={y}
            y2={y}
            stroke="var(--vd-border)"
            strokeDasharray="2 2"
            strokeWidth="0.6"
          />
        ))}
        <polyline
          points={points.join(" ")}
          fill="none"
          stroke="#935073"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {data.map((item, index) => {
          const [x, y] = points[index].split(",");
          return (
            <circle key={item.date} cx={x} cy={y} r="2" fill="var(--vd-chart-dot)">
              <title>{`${item.date}: ${item.count} leads`}</title>
            </circle>
          );
        })}
      </svg>
      <div className="flex justify-between px-1 text-[11px] font-medium text-[#765F76]">
        <span>{data[0].date}</span>
        <span>{data[data.length - 1].date}</span>
      </div>
    </div>
  );
}

export default function DashboardPage({
  data,
  leads,
  loading,
  error,
  searchQuery = "",
  selectedCompanyName,
  startDate = "",
  endDate = "",
  onChangeDateRange,
  onRefreshDashboard,
  onSelectCompany,
  onSelectStatus,
  onViewLead,
  onOpenLeads = () => onSelectStatus("ALL"),
  onOpenInsights = () => onSelectStatus("ALL"),
  onOpenSalesPrediction,
}: DashboardPageProps) {
  const [selectedRecLeadId, setSelectedRecLeadId] = useState("");
  const [recGenerating, setRecGenerating] = useState(false);
  const [recError, setRecError] = useState("");
  const [recNotice, setRecNotice] = useState("");
  const [expandedKpis, setExpandedKpis] = useState<
    Record<MilestoneKpiKey, boolean>
  >({
    conversion: false,
    pipeline: false,
    response: false,
    cycle: false,
  });

  function toggleKpiDetail(key: MilestoneKpiKey) {
    setExpandedKpis((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  const [selectedRecommendationId, setSelectedRecommendationId] = useState<
    string | null
  >(null);
  const pipelineCardRef = useRef<HTMLElement | null>(null);
  const [pipelinePanelHeight, setPipelinePanelHeight] = useState<number | null>(
    null,
  );

  useEffect(() => {
    const element = pipelineCardRef.current;
    if (!element) return;

    const updateHeight = () => {
      const nextHeight = Math.ceil(element.getBoundingClientRect().height);
      if (nextHeight > 0) {
        setPipelinePanelHeight((prev) =>
          prev === nextHeight ? prev : nextHeight,
        );
      }
    };

    updateHeight();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateHeight);
      return () => window.removeEventListener("resize", updateHeight);
    }

    const observer = new ResizeObserver(updateHeight);
    observer.observe(element);
    return () => observer.disconnect();
  }, [loading, data?.sales_pipeline, data?.pipeline_note]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const activePreset = detectDatePreset(startDate, endDate);

  const filteredLeadsByCompany = useMemo(() => {
    const list = data?.leads_by_company ?? [];
    if (!normalizedQuery) return list;
    return list.filter((item) =>
      item.company_name.toLowerCase().includes(normalizedQuery),
    );
  }, [data, normalizedQuery]);

  const filteredRecentLeads = useMemo(() => {
    return leads.filter((lead) => {
      if (startDate || endDate) {
        const createdIso = lead.created_at.slice(0, 10);
        if (startDate && createdIso < startDate) return false;
        if (endDate && createdIso > endDate) return false;
      }
      if (!normalizedQuery) return true;
      return [
        lead.first_name,
        lead.last_name,
        lead.email,
        lead.company_name,
        lead.job_title ?? "",
      ].some((value) => value.toLowerCase().includes(normalizedQuery));
    });
  }, [leads, normalizedQuery, startDate, endDate]);

  const filteredPerformance = useMemo(() => {
    const list = data?.company_performance ?? [];
    if (!normalizedQuery) return list;
    return list.filter((item) =>
      item.company_name.toLowerCase().includes(normalizedQuery),
    );
  }, [data, normalizedQuery]);

  const filteredRecommendations = useMemo(() => {
    const list = data?.followup_recommendations ?? [];
    if (!normalizedQuery) return list;
    return list.filter((item) =>
      [
        item.lead_name,
        item.company_name,
        item.recommended_channel,
        item.recommended_next_action,
      ].some((value) => value.toLowerCase().includes(normalizedQuery)),
    );
  }, [data, normalizedQuery]);

  const selectedRecommendation = useMemo(() => {
    if (!selectedRecommendationId) return null;
    return (
      filteredRecommendations.find(
        (item) => item.artifact_id === selectedRecommendationId,
      ) ??
      (data?.followup_recommendations ?? []).find(
        (item) => item.artifact_id === selectedRecommendationId,
      ) ??
      null
    );
  }, [data, filteredRecommendations, selectedRecommendationId]);

  const selectedRecLead = useMemo(() => {
    if (!selectedRecommendation) return null;
    return leads.find((item) => item.id === selectedRecommendation.lead_id) ?? null;
  }, [leads, selectedRecommendation]);

  const isRecModalOpen = selectedRecommendation !== null;

  useEffect(() => {
    if (!isRecModalOpen) return;

    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth =
      window.innerWidth - document.documentElement.clientWidth;

    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSelectedRecommendationId(null);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.paddingRight = prevBodyPaddingRight;
      window.scrollTo(scrollX, scrollY);
    };
  }, [isRecModalOpen]);

  const effectiveRecLeadId = useMemo(() => {
    if (selectedRecLeadId && leads.some((lead) => lead.id === selectedRecLeadId)) {
      return selectedRecLeadId;
    }
    const preferred =
      leads.find((lead) => lead.status.toUpperCase() === "QUALIFIED") ??
      leads[0];
    return preferred?.id ?? "";
  }, [leads, selectedRecLeadId]);

  async function handleGenerateFollowUp() {
    if (!effectiveRecLeadId) return;
    setRecGenerating(true);
    setRecError("");
    setRecNotice("");
    try {
      const response = await generateOutreachRecommendations(
        effectiveRecLeadId,
        {},
      );
      setRecNotice(response.notice);
      onRefreshDashboard?.();
    } catch (genError) {
      setRecError(
        genError instanceof Error
          ? genError.message
          : "Unable to generate follow-up recommendation.",
      );
    } finally {
      setRecGenerating(false);
    }
  }

  const totalLeads = data?.total_leads ?? 0;
  const qualifiedLeads = data?.qualified_leads ?? 0;
  const convertedLeads = data?.converted_leads ?? 0;
  const totalCompanies = data?.total_companies ?? 0;
  const emailsGenerated = data?.emails_generated ?? 0;
  const avgScore = data?.average_lead_score ?? null;
  const conversionRate = data?.conversion_rate ?? null;
  const qualificationRate = totalLeads
    ? Math.round((qualifiedLeads / totalLeads) * 100)
    : 0;
  const scoreBadge =
    avgScore === null
      ? "No scores"
      : avgScore >= 70
        ? "Hot avg"
        : avgScore >= 40
          ? "Warm avg"
          : "Cold avg";

  return (
    <div className="min-w-0 space-y-5">
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-4 py-2.5 text-sm text-[#935073]"
        >
          {error}
        </p>
      )}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold tracking-tight text-[#2B1D2B]">
            Welcome back!
          </h2>
          <p className="mt-0.5 text-sm text-[#765F76]">
            Here&apos;s what&apos;s happening with your leads today
            {selectedCompanyName ? ` · ${selectedCompanyName}` : ""}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Date Presets + Custom Date Range */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] p-1 shadow-[0_2px_10px_-6px_rgba(80,45,85,0.14)]">
            <span className="inline-flex items-center gap-1 px-2 text-xs font-medium text-[#765F76]">
              <Calendar size={13} />
            </span>
            {(
              [
                { id: "all", label: "All Time" },
                { id: "this_month", label: "This Month" },
                { id: "this_quarter", label: "This Quarter" },
                { id: "this_year", label: "This Year" },
              ] as const
            ).map((preset) => {
              const active = activePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    const range = getPresetRange(preset.id);
                    onChangeDateRange?.(range.start, range.end);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    active
                      ? "bg-[#502D55] text-white shadow-xs"
                      : "text-[#765F76] hover:bg-[#F0E5ED] hover:text-[#502D55]"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
            <div className="hidden h-4 w-px bg-[#E9DCD5] sm:block" />
            <div className="flex flex-wrap items-center gap-1.5 px-1">
              <input
                type="date"
                aria-label="Dashboard start date"
                value={startDate}
                max={endDate || undefined}
                onChange={(event) =>
                  onChangeDateRange?.(event.target.value, endDate)
                }
                className="violet-dusk-input h-7 rounded-lg border border-[#E9DCD5] bg-[#F8F4E9]/60 px-2 text-[11px] text-[#2B1D2B] outline-none focus:border-[#935073]"
              />
              <span className="text-[11px] text-[#765F76]">to</span>
              <input
                type="date"
                aria-label="Dashboard end date"
                value={endDate}
                min={startDate || undefined}
                onChange={(event) =>
                  onChangeDateRange?.(startDate, event.target.value)
                }
                className="violet-dusk-input h-7 rounded-lg border border-[#E9DCD5] bg-[#F8F4E9]/60 px-2 text-[11px] text-[#2B1D2B] outline-none focus:border-[#935073]"
              />
            </div>
          </div>

          <div className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-2 text-xs font-medium text-[#2B1D2B] shadow-[0_2px_10px_-6px_rgba(80,45,85,0.14)]">
            <Mail size={13} className="text-[#935073]" />
            <span className="text-[#935073]">{emailsGenerated} Emails</span>
          </div>
        </div>
      </div>

      {/* Four KPI Cards matching Violet Dusk reference */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Total Leads (Deep Violet) */}
        <section
          className="relative flex h-full min-h-[112px] min-w-0 flex-col justify-center overflow-hidden rounded-2xl p-5 text-white shadow-[0_10px_24px_-12px_rgba(80,45,85,0.45)]"
          style={{
            background: "linear-gradient(135deg, #502D55 0%, #6B3E71 100%)",
          }}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 240 48"
            className="pointer-events-none absolute bottom-0 left-0 w-full"
            preserveAspectRatio="none"
          >
            <path
              d="M0,34 C55,14 115,44 175,24 C205,14 225,22 240,28 L240,48 L0,48 Z"
              fill="#FFFFFF"
              fillOpacity="0.12"
            />
          </svg>
          <div className="relative z-10 flex items-start justify-between gap-2">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15">
                <Users size={22} className="text-white" />
              </div>
              <div>
                <p className="text-3xl font-bold leading-none tracking-tight text-white">
                  {loading ? "—" : data?.total_leads ?? "—"}
                </p>
                <p className="mt-1.5 text-xs font-medium text-[#EADBE7]">
                  Total Leads
                </p>
              </div>
            </div>
            <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-[#FFFCF7]">
              {loading ? "—" : `${qualifiedLeads} qual.`}
            </span>
          </div>
        </section>

        {/* Card 2: Total Companies (Muted Plum) */}
        <section
          className="relative flex h-full min-h-[112px] min-w-0 flex-col justify-center overflow-hidden rounded-2xl p-5 text-white shadow-[0_10px_24px_-12px_rgba(147,80,115,0.4)]"
          style={{
            background: "linear-gradient(135deg, #935073 0%, #AE688C 100%)",
          }}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 240 48"
            className="pointer-events-none absolute bottom-0 left-0 w-full"
            preserveAspectRatio="none"
          >
            <path
              d="M0,30 C60,44 125,14 190,32 C215,38 228,28 240,24 L240,48 L0,48 Z"
              fill="#FFFFFF"
              fillOpacity="0.14"
            />
          </svg>
          <div className="relative z-10 flex items-start justify-between gap-2">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15">
                <Building2 size={22} className="text-white" />
              </div>
              <div>
                <p className="text-3xl font-bold leading-none tracking-tight text-white">
                  {loading ? "—" : totalCompanies}
                </p>
                <p className="mt-1.5 text-xs font-medium text-[#F8F4E9]/90">
                  Total Companies
                </p>
              </div>
            </div>
            <span className="rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-semibold text-[#FFFCF7]">
              {loading ? "—" : `${emailsGenerated} emails`}
            </span>
          </div>
        </section>

        {/* Card 3: Qualified Leads (Warm Cream) */}
        <section
          className="relative flex h-full min-h-[112px] min-w-0 flex-col justify-center overflow-hidden rounded-2xl border border-[#E9DCD5] p-5 shadow-[0_8px_20px_-14px_rgba(80,45,85,0.2)]"
          style={{
            background: "var(--vd-kpi-cream)",
          }}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 240 48"
            className="pointer-events-none absolute bottom-0 left-0 w-full"
            preserveAspectRatio="none"
          >
            <path
              d="M0,34 C65,18 135,44 240,22 L240,48 L0,48 Z"
              fill="#935073"
              fillOpacity="0.1"
            />
          </svg>
          <div className="relative z-10 flex items-start justify-between gap-2">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFFCF7]/75">
                <Target size={22} className="text-[#502D55]" />
              </div>
              <div>
                <p className="text-3xl font-bold leading-none tracking-tight text-[#2B1D2B]">
                  {loading ? "—" : qualifiedLeads}
                </p>
                <p className="mt-1.5 text-xs font-medium text-[#765F76]">
                  Qualified Leads
                </p>
              </div>
            </div>
            <span className="rounded-full bg-[#FFFCF7]/85 px-2.5 py-1 text-[11px] font-semibold text-[#502D55]">
              {loading ? "—" : `${qualificationRate}%`}
            </span>
          </div>
        </section>

        {/* Card 4: Average Lead Score (Ivory / Warm Cream accent) */}
        <section
          className="relative flex h-full min-h-[112px] min-w-0 flex-col justify-center overflow-hidden rounded-2xl border border-[#E9DCD5] p-5 shadow-[0_8px_20px_-14px_rgba(80,45,85,0.16)]"
          style={{
            background: "var(--vd-kpi-ivory)",
          }}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 240 48"
            className="pointer-events-none absolute bottom-0 left-0 w-full"
            preserveAspectRatio="none"
          >
            <path
              d="M0,32 C85,46 155,14 240,30 L240,48 L0,48 Z"
              fill="#F6DBC0"
              fillOpacity="0.55"
            />
          </svg>
          <div className="relative z-10 flex items-start justify-between gap-2">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EADBE7]/65">
                <Star size={22} className="text-[#502D55]" />
              </div>
              <div>
                <p className="text-3xl font-bold leading-none tracking-tight text-[#2B1D2B]">
                  {loading ? "—" : avgScore ?? "—"}
                </p>
                <p className="mt-1.5 text-xs font-medium text-[#765F76]">
                  Avg. Lead Score
                </p>
              </div>
            </div>
            <span className="rounded-full bg-[#EADBE7]/75 px-2.5 py-1 text-[11px] font-semibold text-[#502D55]">
              {loading ? "—" : scoreBadge}
            </span>
          </div>
        </section>
      </div>

      {/* Milestone 4 Performance KPI Cards: Conversion Rate, Pipeline Value, Avg Response Time, Avg Sales Cycle */}
      {(() => {
        const anyExpanded = Object.values(expandedKpis).some(Boolean);
        const hasConversion = !loading && conversionRate !== null;
        const conversionCompact = loading
          ? "—"
          : hasConversion
            ? `${conversionRate}%`
            : "—";
        const conversionDetailed = loading
          ? "—"
          : hasConversion
            ? `${conversionRate}% (${convertedLeads.toLocaleString()} converted / ${totalLeads.toLocaleString()} total leads)`
            : "—";

        const pipelineRaw = data?.pipeline_value ?? null;
        const hasPipeline = !loading && pipelineRaw !== null;
        const pipelineCompact = loading
          ? "—"
          : hasPipeline
            ? formatCompactCurrency(pipelineRaw)
            : "—";
        const pipelineDetailed = loading
          ? "—"
          : hasPipeline
            ? formatFullCurrency(pipelineRaw)
            : "—";

        const responseRaw = data?.average_response_time_hours ?? null;
        const hasResponse = !loading && responseRaw !== null;
        const responseCompact = loading
          ? "—"
          : hasResponse
            ? `${responseRaw} ${responseRaw === 1 ? "hr" : "hrs"}`
            : "—";
        const responseDetailed = loading
          ? "—"
          : hasResponse
            ? formatDetailedHours(responseRaw)
            : "—";

        const cycleRaw = data?.average_sales_cycle_days ?? null;
        const hasCycle = !loading && cycleRaw !== null;
        const cycleCompact = loading
          ? "—"
          : hasCycle
            ? `${cycleRaw} ${cycleRaw === 1 ? "day" : "days"}`
            : "—";
        const cycleDetailed = loading
          ? "—"
          : hasCycle
            ? formatDetailedDays(cycleRaw)
            : "—";

        const cards: {
          key: MilestoneKpiKey;
          label: string;
          icon: typeof TrendingUp;
          iconBgClass: string;
          hasData: boolean;
          badgeText: string;
          compactValue: string;
          detailedValue: string;
          description: string;
        }[] = [
          {
            key: "conversion",
            label: "Conversion Rate",
            icon: TrendingUp,
            iconBgClass: "bg-[#EADBE7]/80 text-[#502D55]",
            hasData: hasConversion,
            badgeText: loading
              ? "—"
              : totalLeads > 0
                ? `${convertedLeads.toLocaleString()}/${totalLeads.toLocaleString()}`
                : "No leads",
            compactValue: conversionCompact,
            detailedValue: conversionCompact,
            description: hasConversion
              ? conversionDetailed
              : "No leads available in the selected range.",
          },
          {
            key: "pipeline",
            label: "Pipeline Value",
            icon: DollarSign,
            iconBgClass: "bg-[#F6DBC0]/65 text-[#502D55]",
            hasData: hasPipeline,
            badgeText: hasPipeline ? "Live" : "Unavailable",
            compactValue: pipelineCompact,
            detailedValue: pipelineDetailed,
            description:
              data?.pipeline_value_note ??
              "Deal values are not recorded on leads.",
          },
          {
            key: "response",
            label: "Avg. Response Time",
            icon: Clock,
            iconBgClass: "bg-[#EADBE7]/65 text-[#935073]",
            hasData: hasResponse,
            badgeText: hasResponse ? "Live" : "Unavailable",
            compactValue: responseCompact,
            detailedValue: responseDetailed,
            description:
              data?.average_response_time_note ??
              "Response timestamps are not recorded.",
          },
          {
            key: "cycle",
            label: "Avg. Sales Cycle",
            icon: Activity,
            iconBgClass: "bg-[#F6DBC0]/65 text-[#935073]",
            hasData: hasCycle,
            badgeText: hasCycle ? "Live" : "Unavailable",
            compactValue: cycleCompact,
            detailedValue: cycleDetailed,
            description:
              data?.average_sales_cycle_note ??
              "Conversion close dates are not tracked.",
          },
        ];

        return (
          <div
            className={`grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4 ${
              anyExpanded ? "items-start" : "items-stretch"
            }`}
          >
            {cards.map((card) => {
              const Icon = card.icon;
              const isExpanded = expandedKpis[card.key];
              const displayedValue = isExpanded
                ? card.detailedValue
                : card.compactValue;
              const valueSizeClass = dynamicKpiValueSizeClass(displayedValue);

              return (
                <button
                  key={card.key}
                  type="button"
                  aria-pressed={isExpanded}
                  onClick={() => toggleKpiDetail(card.key)}
                  title={
                    isExpanded
                      ? "Click to restore compact display"
                      : "Click to reveal detailed value and full note"
                  }
                  className={`group flex w-full min-w-0 cursor-pointer flex-col justify-between gap-3 rounded-2xl border p-5 text-left shadow-[0_8px_20px_-14px_rgba(80,45,85,0.16)] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#935073] ${
                    anyExpanded ? "min-h-[148px]" : "h-full min-h-[148px]"
                  } ${
                    isExpanded
                      ? "border-[#935073] bg-[#FFFCF7] ring-1 ring-[#935073]/25"
                      : "border-[#E9DCD5] bg-[#FFFCF7] hover:border-[#935073]/60 hover:bg-[#F8F4E9]/55"
                  }`}
                >
                  <div className="flex w-full min-w-0 items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${card.iconBgClass}`}
                      >
                        <Icon size={18} />
                      </div>
                      <span className="min-w-0 text-xs font-medium leading-tight text-[#765F76]">
                        {card.label}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        card.hasData
                          ? "bg-[#EADBE7]/85 text-[#502D55]"
                          : "border border-[#E9DCD5] bg-[#F8F4E9] text-[#765F76]"
                      }`}
                    >
                      {card.badgeText}
                    </span>
                  </div>

                  <div className="min-w-0">
                    <p
                      className={`break-words font-bold leading-tight tracking-tight ${valueSizeClass} ${
                        card.hasData ? "text-[#2B1D2B]" : "text-[#765F76]"
                      }`}
                    >
                      {displayedValue}
                    </p>
                  </div>

                  {isExpanded ? (
                    <div className="space-y-2 border-t border-[#E9DCD5]/80 pt-2.5">
                      <p
                        className={`whitespace-normal break-words text-xs leading-5 ${
                          card.hasData
                            ? "font-medium text-[#502D55]"
                            : "text-[#765F76]"
                        }`}
                      >
                        {card.description}
                      </p>
                      <span className="inline-block text-[11px] font-semibold text-[#935073]">
                        Click to collapse
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[11px] text-[#765F76]">
                        {card.hasData
                          ? "Tap for details"
                          : "Tap for status note"}
                      </span>
                      <span className="shrink-0 text-[11px] font-semibold text-[#935073] opacity-85 transition group-hover:opacity-100">
                        Details
                      </span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        );
      })()}

      {/* Sales Pipeline + Automated Follow-up Recommendations */}
      <div
        className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-2"
        style={
          pipelinePanelHeight
            ? ({
                "--pipeline-panel-height": `${pipelinePanelHeight}px`,
              } as CSSProperties)
            : undefined
        }
      >
        <DashboardCard
          cardRef={pipelineCardRef}
          title="Sales Pipeline"
          icon={Filter}
          subtitle="Lead progression stages from CRM status data"
          actionLabel="Manage Leads"
          onAction={onOpenLeads}
          alignTop
          equalHeight={false}
          className="self-start"
        >
          {loading ? (
            <p className="py-4 text-sm text-[#765F76]">Loading pipeline stages…</p>
          ) : (
            <div className="space-y-3">
              {(data?.sales_pipeline ?? []).map((stage, index) => {
                const pct =
                  totalLeads > 0 ? Math.round((stage.count / totalLeads) * 100) : 0;
                const widthPct = stage.count > 0 ? Math.max(6, pct) : 0;
                const stageColors = [
                  "#502D55",
                  "#7A497F",
                  "#935073",
                  "#B87E9C",
                  "#D9A87E",
                ];
                return (
                  <div
                    key={stage.stage}
                    className="rounded-xl border border-[#E9DCD5]/70 bg-[#F8F4E9]/40 px-3.5 py-2.5 transition hover:border-[#935073]/40"
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{
                            backgroundColor:
                              stageColors[index % stageColors.length],
                          }}
                        />
                        {stage.source_status ? (
                          <button
                            type="button"
                            onClick={() => onSelectStatus(stage.source_status!)}
                            className="truncate text-left font-semibold text-[#2B1D2B] transition hover:text-[#935073] hover:underline"
                          >
                            {index + 1}. {stage.stage}
                          </button>
                        ) : (
                          <span className="truncate font-semibold text-[#765F76]">
                            {index + 1}. {stage.stage}
                          </span>
                        )}
                        {!stage.supported && (
                          <span className="shrink-0 rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-2 py-0.5 text-[10px] font-medium text-[#765F76]">
                            Not tracked
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-baseline gap-1.5 tabular-nums">
                        <span className="text-sm font-bold text-[#2B1D2B]">
                          {stage.supported ? stage.count.toLocaleString() : "0"}
                        </span>
                        <span className="text-[11px] font-medium text-[#765F76]">
                          {stage.supported ? `(${pct}%)` : "(Unsupported)"}
                        </span>
                      </div>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#EADBE7]/60">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor:
                            stageColors[index % stageColors.length],
                        }}
                      />
                    </div>
                  </div>
                );
              })}

              {data?.pipeline_note && (
                <div className="flex items-start gap-2 rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/75 px-3.5 py-2.5 text-[11px] leading-4 text-[#765F76]">
                  <Info size={14} className="mt-0.5 shrink-0 text-[#935073]" />
                  <span>{data.pipeline_note}</span>
                </div>
              )}
            </div>
          )}
        </DashboardCard>

        <DashboardCard
          title="Automated Follow-up Recommendations"
          icon={MessageSquare}
          subtitle="AI outreach recommendations ranked by lead qualification score"
          actionLabel="AI Outreach"
          onAction={onOpenInsights}
          alignTop
          equalHeight={false}
          className="max-xl:max-h-[460px] xl:h-[var(--pipeline-panel-height,440px)]"
        >
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
            <div className="shrink-0 space-y-2.5">
              <div className="flex flex-col gap-2 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/65 p-2.5 sm:flex-row sm:items-center">
                <select
                  aria-label="Select lead for AI follow-up recommendation"
                  value={effectiveRecLeadId}
                  onChange={(event) => setSelectedRecLeadId(event.target.value)}
                  disabled={recGenerating || leads.length === 0}
                  className="violet-dusk-input h-9 min-w-0 flex-1 rounded-lg border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 text-xs text-[#2B1D2B] outline-none focus:border-[#935073]"
                >
                  {leads.length === 0 ? (
                    <option value="">No leads available</option>
                  ) : (
                    leads.slice(0, 100).map((lead) => (
                      <option key={lead.id} value={lead.id}>
                        {lead.first_name} {lead.last_name} · {lead.company_name}{" "}
                        ({lead.status})
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  onClick={() => void handleGenerateFollowUp()}
                  disabled={recGenerating || !effectiveRecLeadId}
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#502D55] px-3.5 text-xs font-semibold text-white transition hover:bg-[#935073] disabled:opacity-55"
                >
                  {recGenerating ? (
                    <LoaderCircle size={13} className="animate-spin" />
                  ) : (
                    <Sparkles size={13} />
                  )}
                  <span>
                    {recGenerating ? "Generating…" : "Generate Recommendation"}
                  </span>
                </button>
              </div>

              {recError && (
                <p
                  role="alert"
                  className="rounded-xl border border-[#935073]/30 bg-[#EADBE7]/55 px-3 py-2 text-xs text-[#502D55]"
                >
                  {recError}
                </p>
              )}
              {recNotice && (
                <p className="rounded-xl border border-[#E9DCD5] bg-[#F6DBC0]/35 px-3 py-2 text-xs text-[#502D55]">
                  {recNotice}
                </p>
              )}
            </div>

            <div className="vd-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto pr-1">
              {loading ? (
                <p className="py-4 text-sm text-[#765F76]">
                  Loading follow-up recommendations…
                </p>
              ) : filteredRecommendations.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E9DCD5] bg-[#F8F4E9]/50 p-5 text-center text-xs text-[#765F76]">
                  No saved AI follow-up recommendations match this filter yet.
                  Select a lead above and click{" "}
                  <strong className="text-[#502D55]">
                    Generate Recommendation
                  </strong>{" "}
                  to run the existing AI advisor.
                </div>
              ) : (
                <div className="space-y-2.5 pb-0.5">
                  {filteredRecommendations.map((rec) => {
                    const matchedLead = leads.find(
                      (item) => item.id === rec.lead_id,
                    );
                    const priorityStyle =
                      rec.priority === "High"
                        ? "bg-[#502D55] text-white"
                        : rec.priority === "Medium"
                          ? "bg-[#F6DBC0] text-[#502D55]"
                          : "bg-[#EADBE7]/80 text-[#765F76]";
                    return (
                      <article
                        key={rec.artifact_id}
                        className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/45 p-3 transition hover:border-[#935073]/45"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <button
                                type="button"
                                disabled={!matchedLead}
                                onClick={() =>
                                  matchedLead && onViewLead(matchedLead)
                                }
                                className="max-w-full truncate text-left text-sm font-semibold text-[#502D55] hover:text-[#935073] hover:underline disabled:no-underline"
                              >
                                {rec.lead_name}
                              </button>
                              <span className="max-w-full truncate text-xs text-[#765F76]">
                                · {rec.company_name}
                              </span>
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${priorityStyle}`}
                            >
                              {rec.priority} · {rec.lead_score}
                            </span>
                            <span className="rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-2 py-0.5 text-[10px] font-medium text-[#502D55]">
                              {rec.recommended_channel}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedRecommendationId(rec.artifact_id)
                              }
                              className="inline-flex items-center rounded-lg border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 py-0.5 text-[11px] font-semibold text-[#935073] transition hover:border-[#935073]/50 hover:bg-[#F0E5ED]/60 hover:text-[#502D55]"
                            >
                              Details
                            </button>
                          </div>
                        </div>

                        <p className="mt-1.5 line-clamp-1 text-xs text-[#2B1D2B]">
                          <span className="font-semibold text-[#502D55]">
                            Next:
                          </span>{" "}
                          {rec.recommended_next_action}
                        </p>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </DashboardCard>
      </div>

      {/* Middle Row: Donut Chart + Vertical Bar Chart */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <DashboardCard
          title="Lead Status Distribution"
          icon={BarChart2}
          actionLabel="View Details"
          onAction={onOpenLeads}
        >
          <StatusDonutChart
            data={data?.status_distribution ?? []}
            onSelect={onSelectStatus}
          />
        </DashboardCard>

        <DashboardCard
          title="Leads by Company"
          icon={TrendingUp}
          actionLabel="View Details"
          onAction={onOpenLeads}
        >
          <LeadsByCompanyColumnChart
            data={filteredLeadsByCompany}
            onSelect={onSelectCompany}
          />
        </DashboardCard>
      </div>

      {/* Bottom Row: AI Insights + Recent Leads */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="relative overflow-hidden rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
          <svg
            aria-hidden="true"
            viewBox="0 0 420 56"
            className="pointer-events-none absolute bottom-0 left-0 w-full"
            preserveAspectRatio="none"
          >
            <path
              d="M0,42 C110,16 250,52 420,24 L420,56 L0,56 Z"
              fill="#EADBE7"
              fillOpacity="0.45"
            />
          </svg>
          <div className="relative z-10 flex h-full flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles size={17} className="text-[#502D55]" />
                <h3 className="text-[15px] font-semibold text-[#2B1D2B]">
                  AI Insights
                </h3>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EADBE7]/70 px-2.5 py-1 text-[11px] font-medium text-[#502D55]">
                <Mail size={12} />
                {loading ? "—" : `${emailsGenerated} Emails Generated`}
              </span>
            </div>

            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3.5">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#F6DBC0]/80 text-[#502D55] ring-4 ring-[#F6DBC0]/30">
                  <Lightbulb size={22} />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#2B1D2B]">
                    {loading
                      ? "Calculating workspace insights…"
                      : `${qualifiedLeads} of ${totalLeads} leads are qualified (${qualificationRate}%)`}
                  </p>
                  <p className="mt-0.5 text-xs text-[#765F76]">
                    {loading
                      ? "Syncing live PostgreSQL intelligence."
                      : `Average lead score ${avgScore ?? "—"} across ${totalCompanies} companies with ${emailsGenerated} AI email draft(s).`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenInsights}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-full bg-[#935073] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#502D55] sm:self-auto"
              >
                <span>View Insights</span>
                <ArrowRight size={13} />
              </button>
            </div>
          </div>
        </section>

        <DashboardCard
          title="Recent Leads"
          icon={Users}
          actionLabel="View All"
          onAction={onOpenLeads}
        >
          {loading ? (
            <p className="py-6 text-sm text-[#765F76]">Loading leads…</p>
          ) : filteredRecentLeads.length === 0 ? (
            <p className="py-6 text-sm text-[#765F76]">
              {normalizedQuery
                ? "No leads match your search."
                : "No leads in this company scope."}
            </p>
          ) : (
            <div className="divide-y divide-[#E9DCD5]/70">
              {filteredRecentLeads.slice(0, 4).map((lead) => (
                <button
                  key={lead.id}
                  type="button"
                  onClick={() => onViewLead(lead)}
                  className="grid w-full grid-cols-[minmax(0,1.2fr)_auto_minmax(0,0.9fr)_auto_auto] items-center gap-3 py-2.5 text-left transition hover:bg-[#F8F4E9]/80"
                >
                  <span className="truncate text-sm font-medium text-[#2B1D2B]">
                    {lead.first_name} {lead.last_name}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      statusBadgeClasses[lead.status.toUpperCase()] ??
                      "bg-[#EADBE7] text-[#502D55]"
                    }`}
                  >
                    {formatStatusLabel(lead.status)}
                  </span>
                  <span className="hidden truncate text-xs text-[#765F76] sm:block">
                    {lead.company_name}
                  </span>
                  <span className="hidden text-xs text-[#765F76] md:block">
                    {new Date(lead.created_at).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </span>
                  <ChevronRight size={15} className="text-[#765F76]" />
                </button>
              ))}
            </div>
          )}
        </DashboardCard>
      </div>

      {/* Preserved Secondary Real Analytics (Score Distribution, 30-Day Trends & Company Performance) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <DashboardCard
          title="Lead Score Distribution"
          subtitle="Live scores from current lead and company fields"
        >
          <ScoreDistributionBars data={data?.score_distribution ?? []} />
        </DashboardCard>

        <DashboardCard
          title="Lead Creation Trends"
          subtitle="Database-created leads over the last 30 days"
        >
          <CreationTrendChart data={data?.lead_creation_trends ?? []} />
        </DashboardCard>
      </div>

      <DashboardCard
        title="Company-wise Lead Performance"
        subtitle="Qualified, converted, and current average score"
      >
        <div className="min-w-0">
          {!filteredPerformance.length ? (
            <p className="py-5 text-center text-sm text-[#765F76]">
              No company performance data yet.
            </p>
          ) : (
            <>
              <div className="space-y-2.5 sm:hidden">
                {filteredPerformance.slice(0, 8).map((company) => (
                  <div
                    key={`mobile-${company.company_id}-${company.company_name}`}
                    className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/55 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={!company.company_id}
                        onClick={() =>
                          company.company_id &&
                          onSelectCompany(company.company_id)
                        }
                        className="truncate text-left text-sm font-semibold text-[#502D55] hover:text-[#935073] hover:underline disabled:text-[#765F76] disabled:no-underline"
                      >
                        {company.company_name}
                      </button>
                      <span className="shrink-0 rounded-full bg-[#EADBE7] px-2.5 py-0.5 text-[11px] font-semibold text-[#502D55]">
                        Avg: {company.average_score ?? "—"}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
                      <div className="rounded-lg bg-[#FFFCF7] px-2 py-1.5">
                        <span className="block text-[10px] text-[#765F76]">Leads</span>
                        <span className="font-semibold text-[#2B1D2B]">{company.total_leads}</span>
                      </div>
                      <div className="rounded-lg bg-[#FFFCF7] px-2 py-1.5">
                        <span className="block text-[10px] text-[#765F76]">Qualified</span>
                        <span className="font-semibold text-[#2B1D2B]">{company.qualified_leads}</span>
                      </div>
                      <div className="rounded-lg bg-[#FFFCF7] px-2 py-1.5">
                        <span className="block text-[10px] text-[#765F76]">Converted</span>
                        <span className="font-semibold text-[#2B1D2B]">{company.converted_leads}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="sticky top-0 bg-[#F8F4E9] text-xs text-[#765F76]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Company</th>
                  <th className="px-3 py-2 font-semibold">Leads</th>
                  <th className="px-3 py-2 font-semibold">Qualified</th>
                  <th className="px-3 py-2 font-semibold">Converted</th>
                  <th className="px-3 py-2 font-semibold">Avg. score</th>
                </tr>
              </thead>
              <tbody>
                {filteredPerformance.slice(0, 8).map((company) => (
                  <tr
                    key={`${company.company_id}-${company.company_name}`}
                    className="border-t border-[#E9DCD5]/70"
                  >
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        disabled={!company.company_id}
                        onClick={() =>
                          company.company_id &&
                          onSelectCompany(company.company_id)
                        }
                        className="truncate font-medium text-[#502D55] hover:text-[#935073] hover:underline disabled:text-[#765F76] disabled:no-underline"
                      >
                        {company.company_name}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-[#2B1D2B]">
                      {company.total_leads}
                    </td>
                    <td className="px-3 py-2 text-[#2B1D2B]">
                      {company.qualified_leads}
                    </td>
                    <td className="px-3 py-2 text-[#2B1D2B]">
                      {company.converted_leads}
                    </td>
                    <td className="px-3 py-2 text-[#765F76]">
                      {company.average_score ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
              </div>
            </>
          )}
        </div>
      </DashboardCard>

      <SalesDashboardSection onOpenPrediction={onOpenSalesPrediction} />

      {selectedRecommendation && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2B1D2B]/45 p-3 sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedRecommendationId(null);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="followup-recommendation-modal-title"
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] shadow-2xl"
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#E9DCD5] px-5 pt-5 pb-3.5 sm:px-6 sm:pt-6">
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EADBE7] text-[#502D55]">
                  <MessageSquare size={18} />
                </div>
                <div className="min-w-0">
                  <h2
                    id="followup-recommendation-modal-title"
                    className="text-lg font-semibold leading-tight text-[#2B1D2B]"
                  >
                    {selectedRecommendation.lead_name}
                  </h2>
                  <p className="mt-0.5 break-words text-xs text-[#765F76]">
                    {selectedRecommendation.company_name}
                    {selectedRecLead?.job_title
                      ? ` · ${selectedRecLead.job_title}`
                      : ""}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close recommendation details"
                onClick={() => setSelectedRecommendationId(null)}
                className="shrink-0 rounded-xl p-2 text-[#765F76] transition hover:bg-[#F0E5ED] hover:text-[#502D55]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="vd-scrollbar min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto px-5 py-4 sm:px-6">
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/65 px-3.5 py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#765F76]">
                    Lead Email
                  </dt>
                  <dd className="mt-1 break-all text-sm text-[#2B1D2B]">
                    {selectedRecommendation.lead_email ||
                      selectedRecLead?.email ||
                      "Not recorded"}
                  </dd>
                </div>
                <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/65 px-3.5 py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#765F76]">
                    Company & Status
                  </dt>
                  <dd className="mt-1 break-words text-sm text-[#2B1D2B]">
                    {selectedRecommendation.company_name} ·{" "}
                    <span className="font-semibold text-[#502D55]">
                      {selectedRecLead?.status ??
                        selectedRecommendation.lead_status}
                    </span>
                  </dd>
                </div>
                <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/65 px-3.5 py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#765F76]">
                    Priority & Score
                  </dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[#2B1D2B]">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        selectedRecommendation.priority === "High"
                          ? "bg-[#502D55] text-white"
                          : selectedRecommendation.priority === "Medium"
                            ? "bg-[#F6DBC0] text-[#502D55]"
                            : "bg-[#EADBE7]/80 text-[#765F76]"
                      }`}
                    >
                      {selectedRecommendation.priority}
                    </span>
                    <span className="font-semibold text-[#502D55]">
                      {selectedRecommendation.lead_score}/100
                    </span>
                  </dd>
                </div>
                <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/65 px-3.5 py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#765F76]">
                    Communication Channel
                  </dt>
                  <dd className="mt-1 text-sm font-medium text-[#2B1D2B]">
                    {selectedRecommendation.recommended_channel}
                  </dd>
                </div>
                {selectedRecLead?.phone && (
                  <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/65 px-3.5 py-2.5">
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#765F76]">
                      Phone
                    </dt>
                    <dd className="mt-1 text-sm text-[#2B1D2B]">
                      {selectedRecLead.phone}
                    </dd>
                  </div>
                )}
                {typeof selectedRecLead?.deal_value === "number" && (
                  <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/65 px-3.5 py-2.5">
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#765F76]">
                      Deal Value
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-[#502D55]">
                      {formatFullCurrency(selectedRecLead.deal_value)}
                    </dd>
                  </div>
                )}
              </dl>

              <div className="rounded-xl border border-[#E9DCD5] bg-[#F6DBC0]/25 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#502D55]">
                  Recommended Next Action
                </p>
                <p className="mt-1 whitespace-normal break-words text-sm font-medium leading-6 text-[#2B1D2B]">
                  {selectedRecommendation.recommended_next_action}
                </p>
              </div>

              <div className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/60 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#765F76]">
                  Full Recommendation Reason
                </p>
                <p className="mt-1 whitespace-normal break-words text-sm leading-6 text-[#2B1D2B]">
                  {selectedRecommendation.suggested_approach}
                </p>
                <p className="mt-2.5 text-[11px] text-[#765F76]">
                  Generated{" "}
                  {new Date(
                    selectedRecommendation.generated_at,
                  ).toLocaleString()}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-[#E9DCD5] bg-[#FFFCF7] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
              {selectedRecLead && (
                <button
                  type="button"
                  onClick={() => {
                    const leadToOpen = selectedRecLead;
                    setSelectedRecommendationId(null);
                    onViewLead(leadToOpen);
                  }}
                  className="rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-4 py-2 text-xs font-semibold text-[#502D55] transition hover:border-[#935073]/60 hover:bg-[#F0E5ED]"
                >
                  Open Full Lead Profile
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedRecommendationId(null)}
                className="rounded-xl bg-[#502D55] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#935073]"
              >
                Close
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
