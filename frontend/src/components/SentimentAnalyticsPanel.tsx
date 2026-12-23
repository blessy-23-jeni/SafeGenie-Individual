import {
  Activity,
  AlertCircle,
  LoaderCircle,
  Minus,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useState } from "react";
import type {
  CustomerSentimentTrendGroup,
  SentimentAnalyticsResponse,
  SentimentTrendDirection,
} from "../services/conversationService";

const DIRECTION_STYLES: Record<
  SentimentTrendDirection,
  { label: string; classes: string }
> = {
  improving: {
    label: "Improving",
    classes: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  declining: {
    label: "Declining",
    classes: "border-[#935073]/35 bg-[#935073]/15 text-[#935073]",
  },
  stable: {
    label: "Stable",
    classes: "border-[#E9DCD5] bg-[#F8F4E9] text-[#502D55]",
  },
  insufficient_data: {
    label: "1 conversation",
    classes: "border-[#E9DCD5] bg-[#FFFCF7] text-[#765F76]",
  },
};

function DirectionIcon({
  direction,
}: {
  direction: SentimentTrendDirection;
}) {
  if (direction === "improving") return <TrendingUp size={13} />;
  if (direction === "declining") return <TrendingDown size={13} />;
  return <Minus size={13} />;
}

function formatShortDDMM(isoValue: string): string {
  const dt = new Date(isoValue);
  if (Number.isNaN(dt.getTime())) return isoValue;
  const day = String(dt.getDate()).padStart(2, "0");
  const month = String(dt.getMonth() + 1).padStart(2, "0");
  return `${day}/${month}`;
}

function polarityToY(polarity: number): number {
  if (polarity >= 0.5) return 24;
  if (polarity <= -0.5) return 116;
  return 70;
}

function pointColor(sentiment: string): string {
  if (sentiment === "Positive") return "#502D55";
  if (sentiment === "Negative") return "#935073";
  return "#C87D55";
}

interface SentimentAnalyticsPanelProps {
  analytics: SentimentAnalyticsResponse | null;
  loading: boolean;
  error: string;
  scope: "lead" | "company";
  onChangeScope: (scope: "lead" | "company") => void;
  onSelectConversation: (conversationId: string) => void;
}

export default function SentimentAnalyticsPanel({
  analytics,
  loading,
  error,
  scope,
  onChangeScope,
  onSelectConversation,
}: SentimentAnalyticsPanelProps) {
  const [selectedEntityId, setSelectedEntityId] = useState("");
  const [expanded, setExpanded] = useState(true);

  const trends = analytics?.trends ?? [];
  const activeGroup: CustomerSentimentTrendGroup | null =
    trends.find((item) => item.entity_id === selectedEntityId) ??
    trends[0] ??
    null;

  const summary = analytics?.summary;

  return (
    <section className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-4 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)] sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Activity size={18} className="shrink-0 text-[#935073]" />
            <h3 className="text-base font-semibold text-[#2B1D2B]">
              Customer Sentiment &amp; Interest Trends
            </h3>
            {summary && summary.declining_groups > 0 && (
              <span className="rounded-full border border-[#935073]/30 bg-[#935073]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#935073]">
                {summary.declining_groups} declining
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#765F76]">
            Track customer sentiment shifts, buying interest, and confidence across
            conversations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#E9DCD5] bg-[#F8F4E9] p-1">
            <button
              type="button"
              onClick={() => {
                setSelectedEntityId("");
                onChangeScope("lead");
              }}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                scope === "lead"
                  ? "bg-[#502D55] text-white"
                  : "text-[#765F76] hover:text-[#2B1D2B]"
              }`}
            >
              By Lead
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedEntityId("");
                onChangeScope("company");
              }}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                scope === "company"
                  ? "bg-[#502D55] text-white"
                  : "text-[#765F76] hover:text-[#2B1D2B]"
              }`}
            >
              By Company
            </button>
          </div>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9] px-3 py-1.5 text-xs font-semibold text-[#502D55] transition hover:bg-[#F0E5ED]"
          >
            {expanded ? "Hide" : "Show"}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-4 space-y-4">
          {error ? (
            <p
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/60 px-3.5 py-2.5 text-xs text-[#502D55]"
            >
              <AlertCircle size={15} className="shrink-0 text-[#935073]" />
              {error}
            </p>
          ) : loading && !analytics ? (
            <div className="flex items-center gap-2 py-6 text-xs text-[#765F76]">
              <LoaderCircle size={15} className="animate-spin text-[#935073]" />
              Loading sentiment analytics…
            </div>
          ) : !summary || summary.analyzed_conversations === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E9DCD5] bg-[#F8F4E9]/55 px-4 py-6 text-center text-xs text-[#765F76]">
              Analyze a conversation transcript or HubSpot engagement to unlock
              sentiment distribution, interest levels, and customer trend tracking.
            </div>
          ) : (
            <>
              {/* Compact Summary Metrics */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/70 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#765F76]">
                    Sentiment Mix
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                    <span className="rounded-full bg-[#F6DBC0]/80 px-2 py-0.5 text-[#502D55]">
                      +{summary.positive_count} Pos
                    </span>
                    <span className="rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-2 py-0.5 text-[#765F76]">
                      {summary.neutral_count} Neu
                    </span>
                    <span className="rounded-full bg-[#935073]/15 px-2 py-0.5 text-[#935073]">
                      -{summary.negative_count} Neg
                    </span>
                    {summary.cautious_count > 0 && (
                      <span className="rounded-full bg-[#EADBE7] px-2 py-0.5 text-[#502D55]">
                        {summary.cautious_count} Cautious
                      </span>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/70 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#765F76]">
                    Buying Interest
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                    <span className="rounded-full bg-[#502D55] px-2 py-0.5 text-white">
                      {summary.high_interest_count} High
                    </span>
                    <span className="rounded-full bg-[#F6DBC0] px-2 py-0.5 text-[#502D55]">
                      {summary.medium_interest_count} Med
                    </span>
                    <span className="rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-2 py-0.5 text-[#765F76]">
                      {summary.low_interest_count} Low
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/70 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#765F76]">
                    Est. Avg Confidence
                  </p>
                  <p className="mt-1 text-lg font-bold text-[#2B1D2B]">
                    {summary.average_confidence !== null
                      ? `${Math.round(summary.average_confidence * 100)}%`
                      : "—"}
                  </p>
                  <p className="text-[10px] text-[#765F76]">
                    {summary.analyzed_conversations} of{" "}
                    {summary.total_conversations} analyzed
                  </p>
                </div>

                <div className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/70 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#765F76]">
                    Customer Trajectories
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">
                      {summary.improving_groups} Improving
                    </span>
                    <span className="rounded-full bg-[#EADBE7] px-2 py-0.5 text-[#502D55]">
                      {summary.stable_groups} Stable
                    </span>
                    <span className="rounded-full bg-[#935073]/15 px-2 py-0.5 text-[#935073]">
                      {summary.declining_groups} Declining
                    </span>
                  </div>
                </div>
              </div>

              {/* Trend Selector & Trajectory Chart */}
              {trends.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#E9DCD5] bg-[#F8F4E9]/50 px-4 py-4 text-xs text-[#765F76]">
                  Link analyzed conversations to a{" "}
                  {scope === "lead" ? "lead" : "company"} to visualize
                  cross-conversation sentiment trajectories.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.35fr)]">
                  <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                    {trends.map((group) => {
                      const active = activeGroup?.entity_id === group.entity_id;
                      const style = DIRECTION_STYLES[group.trend_direction];
                      return (
                        <button
                          key={group.entity_id}
                          type="button"
                          onClick={() => setSelectedEntityId(group.entity_id)}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl border p-2.5 text-left transition ${
                            active
                              ? "border-[#935073] bg-[#EADBE7]/45"
                              : "border-[#E9DCD5] bg-[#FFFCF7] hover:bg-[#F0E5ED]/60"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[#2B1D2B]">
                              {group.entity_name}
                            </p>
                            <p className="truncate text-[11px] text-[#765F76]">
                              {group.analyzed_count} call(s) · Latest:{" "}
                              {group.latest_sentiment}
                              {group.latest_confidence !== null
                                ? ` (${Math.round(group.latest_confidence * 100)}%)`
                                : ""}
                            </p>
                          </div>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${style.classes}`}
                          >
                            <DirectionIcon direction={group.trend_direction} />
                            {style.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {activeGroup && (
                    <div className="min-w-0 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/65 p-3.5">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="truncate text-xs font-bold text-[#2B1D2B]">
                            {activeGroup.entity_name}
                            {activeGroup.subtitle
                              ? ` · ${activeGroup.subtitle}`
                              : ""}
                          </h4>
                          <p className="text-[11px] text-[#765F76]">
                            {activeGroup.points.length < 2
                              ? "Only 1 analyzed conversation recorded so far. Analyze another conversation to track sentiment shifts."
                              : "Click any point to inspect that conversation."}
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            DIRECTION_STYLES[activeGroup.trend_direction].classes
                          }`}
                        >
                          <DirectionIcon
                            direction={activeGroup.trend_direction}
                          />
                          {DIRECTION_STYLES[activeGroup.trend_direction].label}
                        </span>
                      </div>

                      <div className="overflow-x-auto">
                        <svg
                          viewBox={`0 0 ${Math.max(360, activeGroup.points.length * 88)} 150`}
                          className="h-36 w-full min-w-[320px]"
                          role="img"
                          aria-label={`Sentiment trajectory for ${activeGroup.entity_name}`}
                        >
                          {/* Horizontal guide lines */}
                          {[
                            { y: 24, label: "Positive" },
                            { y: 70, label: "Neutral" },
                            { y: 116, label: "Negative" },
                          ].map((line) => (
                            <g key={line.label}>
                              <line
                                x1="64"
                                y1={line.y}
                                x2={Math.max(340, activeGroup.points.length * 88 - 20)}
                                y2={line.y}
                                stroke="#E9DCD5"
                                strokeDasharray="3 3"
                              />
                              <text
                                x="6"
                                y={line.y + 4}
                                fontSize="10"
                                fill="#765F76"
                              >
                                {line.label}
                              </text>
                            </g>
                          ))}

                          {(() => {
                            const pts = activeGroup.points;
                            const chartWidth = Math.max(360, pts.length * 88);
                            const startX = 88;
                            const endX = chartWidth - 36;
                            const coords = pts.map((pt, idx) => {
                              const x =
                                pts.length === 1
                                  ? (startX + endX) / 2
                                  : startX +
                                    (idx * (endX - startX)) / (pts.length - 1);
                              const y = polarityToY(pt.polarity_score);
                              return { x, y, pt };
                            });

                            const pathD = coords
                              .map(
                                (c, idx) =>
                                  `${idx === 0 ? "M" : "L"} ${c.x} ${c.y}`,
                              )
                              .join(" ");

                            return (
                              <>
                                {coords.length > 1 && (
                                  <path
                                    d={pathD}
                                    fill="none"
                                    stroke="#935073"
                                    strokeWidth="2.5"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                )}
                                {coords.map(({ x, y, pt }) => (
                                  <g
                                    key={pt.conversation_id}
                                    onClick={() =>
                                      onSelectConversation(pt.conversation_id)
                                    }
                                    className="cursor-pointer"
                                  >
                                    <circle
                                      cx={x}
                                      cy={y}
                                      r="6"
                                      fill={pointColor(pt.sentiment)}
                                      stroke="#FFFCF7"
                                      strokeWidth="2"
                                    />
                                    <title>
                                      {`${pt.title} — ${pt.sentiment}${
                                        pt.sentiment_confidence !== null
                                          ? ` (${Math.round(pt.sentiment_confidence * 100)}% est.)`
                                          : ""
                                      }`}
                                    </title>
                                    <text
                                      x={x}
                                      y="140"
                                      textAnchor="middle"
                                      fontSize="10"
                                      fill="#765F76"
                                    >
                                      {formatShortDDMM(pt.timestamp)}
                                    </text>
                                  </g>
                                ))}
                              </>
                            );
                          })()}
                        </svg>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <p className="text-[11px] text-[#765F76]">{analytics.notice}</p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
