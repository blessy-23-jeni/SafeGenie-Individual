import { AlertCircle, Gauge, LoaderCircle, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { scoreLead, type LeadScoreResponse } from "../services/aiService";
import type { Lead } from "../services/leadService";
import type { Company } from "../services/platformService";
import LeadSelect from "./LeadSelect";

const fieldClasses =
  "violet-dusk-input w-full rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-2.5 text-sm text-[#2B1D2B] outline-none placeholder:text-[#765F76] focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]";

const categoryBadgeStyles: Record<"Hot" | "Warm" | "Cold", string> = {
  Hot: "border border-[#935073]/30 bg-[#EADBE7] text-[#502D55]",
  Warm: "border border-[#F6DBC0] bg-[#F6DBC0]/85 text-[#502D55]",
  Cold: "border border-[#E9DCD5] bg-[#F8F4E9] text-[#765F76]",
};

interface LeadScoringPageProps {
  leads: Lead[];
  companies?: Company[];
  selectedCompanyId?: string;
  searchQuery?: string;
  onRefresh?: () => void;
}

interface SessionScoreEntry {
  leadId: string;
  leadName: string;
  companyName: string;
  response: LeadScoreResponse;
}

export default function LeadScoringPage({
  leads,
  companies = [],
  selectedCompanyId = "",
  searchQuery = "",
  onRefresh = () => {},
}: LeadScoringPageProps) {
  const [selectedLeadId, setSelectedLeadId] = useState("");
  const [industry, setIndustry] = useState("");
  const [website, setWebsite] = useState("");
  const [description, setDescription] = useState("");
  const [engagementContext, setEngagementContext] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<LeadScoreResponse | null>(null);
  const [sessionScores, setSessionScores] = useState<SessionScoreEntry[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<
    "ALL" | "Hot" | "Warm" | "Cold"
  >("ALL");

  const companyNameMap = useMemo(
    () =>
      new Map(companies.map((company) => [company.id, company.company_name])),
    [companies],
  );

  const selectedCompany = useMemo(
    () => companies.find((company) => company.id === selectedCompanyId),
    [companies, selectedCompanyId],
  );

  const filteredLeads = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return leads;
    return leads.filter((lead) => {
      const companyName = lead.company_id
        ? (companyNameMap.get(lead.company_id) ?? lead.company_name)
        : lead.company_name;
      return [
        lead.first_name,
        lead.last_name,
        lead.email ?? "",
        lead.job_title ?? "",
        companyName,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  }, [leads, companyNameMap, searchQuery]);

  const rankedSessionScores = useMemo(() => {
    return [...sessionScores]
      .filter((entry) =>
        categoryFilter === "ALL"
          ? true
          : entry.response.result.category === categoryFilter,
      )
      .sort((a, b) => b.response.result.score - a.response.result.score);
  }, [sessionScores, categoryFilter]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedLeadId) {
      setError("Select a lead before calculating its score.");
      return;
    }

    setLoading(true);
    setError("");
    setResult(null);
    try {
      const calculated = await scoreLead(selectedLeadId, {
        industry: industry.trim() || undefined,
        company_website: website.trim() || undefined,
        company_description: description.trim() || undefined,
        engagement_context: engagementContext.trim() || undefined,
      });
      setResult(calculated);
      const lead = leads.find((item) => item.id === selectedLeadId);
      const leadName = lead
        ? `${lead.first_name} ${lead.last_name}`.trim()
        : "Lead";
      const companyName = lead?.company_id
        ? (companyNameMap.get(lead.company_id) ?? lead.company_name)
        : (lead?.company_name ?? "");
      setSessionScores((current) => [
        {
          leadId: selectedLeadId,
          leadName,
          companyName,
          response: calculated,
        },
        ...current.filter((entry) => entry.leadId !== selectedLeadId),
      ]);
      onRefresh();
    } catch (scoreError) {
      setError(
        scoreError instanceof Error
          ? scoreError.message
          : "Unable to calculate lead score.",
      );
    } finally {
      setLoading(false);
    }
  }

  const scoreValue = result?.result.score ?? 0;
  const scoreStroke =
    result?.result.category === "Hot"
      ? "var(--vd-score-hot)"
      : result?.result.category === "Warm"
        ? "var(--vd-score-warm)"
        : "var(--vd-score-cold)";
  const scoreTextClass =
    result?.result.category === "Hot"
      ? "text-[#502D55]"
      : result?.result.category === "Warm"
        ? "text-[#935073]"
        : "text-[#765F76]";
  const gaugeRadius = 32;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const gaugeDashOffset =
    gaugeCircumference -
    (Math.min(100, Math.max(0, scoreValue)) / 100) * gaugeCircumference;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold tracking-tight text-[#2B1D2B]">
            Lead Scoring
          </h2>
          <p className="mt-0.5 text-sm text-[#765F76]">
            Calculate weighted qualification scores, inspect factor breakdowns,
            and review priority tiers
          </p>
        </div>

        <div className="inline-flex shrink-0 items-center gap-2 self-start rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3.5 py-2 text-xs font-medium text-[#2B1D2B] shadow-[0_2px_10px_-6px_rgba(80,45,85,0.14)] sm:self-auto">
          <Gauge size={14} className="text-[#935073]" />
          <span>
            {selectedCompany ? selectedCompany.company_name : "All Companies"}
          </span>
          <span className="text-[#E9DCD5]">|</span>
          <span className="text-[#765F76]">{filteredLeads.length} leads</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(300px,0.82fr)_minmax(0,1.18fr)]">
        <section className="min-w-0 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
          <div className="mb-4 flex items-start gap-3">
            <div className="rounded-xl bg-[#EADBE7]/75 p-2.5 text-[#502D55]">
              <Gauge size={20} />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#2B1D2B]">
                Lead qualification score
              </h3>
              <p className="mt-0.5 text-sm text-[#765F76]">
                A transparent prioritization baseline, not a conversion
                probability.
              </p>
            </div>
          </div>

          <form onSubmit={submit} className="space-y-3">
            <LeadSelect
              leads={filteredLeads}
              value={selectedLeadId}
              onChange={(leadId) => {
                setSelectedLeadId(leadId);
                setResult(null);
                setError("");
                const lead = leads.find((item) => item.id === leadId);
                const company = companies.find(
                  (item) => item.id === lead?.company_id,
                );
                setIndustry(company?.industry ?? "");
                setWebsite(company?.website ?? "");
                setDescription(company?.description ?? "");
              }}
              labelClassName="block space-y-1.5 text-sm font-medium text-[#2B1D2B]"
              selectClassName={fieldClasses}
              emptyHintClassName="block text-xs font-normal text-[#935073]"
            />
            <label className="block space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              Industry (optional)
              <input
                maxLength={120}
                placeholder="Uses saved company industry"
                value={industry}
                onChange={(event) => setIndustry(event.target.value)}
                className={fieldClasses}
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              Company website (optional)
              <input
                type="url"
                placeholder="https://example.com"
                value={website}
                onChange={(event) => setWebsite(event.target.value)}
                className={fieldClasses}
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              Company description (optional)
              <textarea
                rows={2}
                maxLength={3000}
                placeholder="Company summary or domain context"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className={fieldClasses}
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              Verified engagement context (optional)
              <textarea
                rows={3}
                maxLength={3000}
                placeholder="Only enter activity you can verify; none is inferred."
                value={engagementContext}
                onChange={(event) => setEngagementContext(event.target.value)}
                className={fieldClasses}
              />
            </label>
            {error && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/55 px-3.5 py-2.5 text-sm text-[#502D55]"
              >
                <AlertCircle
                  size={17}
                  className="mt-0.5 shrink-0 text-[#935073]"
                />
                <span>{error}</span>
              </p>
            )}
            <button
              type="submit"
              disabled={loading || !filteredLeads.length}
              className="flex items-center justify-center gap-2 rounded-xl bg-[#935073] px-4 py-2.5 text-sm font-medium text-white shadow-xs transition hover:bg-[#502D55] disabled:opacity-60"
            >
              {loading ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : (
                <Sparkles size={16} />
              )}
              {loading ? "Calculating..." : "Calculate score"}
            </button>
          </form>
        </section>

        <section className="min-w-0 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
          {loading ? (
            <div className="flex min-h-64 items-center justify-center gap-2.5 text-sm text-[#765F76]">
              <LoaderCircle
                size={18}
                className="animate-spin text-[#935073]"
              />
              <span>Calculating lead qualification score...</span>
            </div>
          ) : !result ? (
            <div className="flex min-h-72 flex-col items-center justify-center rounded-xl border border-dashed border-[#E9DCD5] bg-[#F8F4E9]/55 px-6 text-center">
              <div className="rounded-2xl bg-[#EADBE7]/75 p-3 text-[#502D55]">
                <Gauge size={28} />
              </div>
              <p className="mt-3 text-sm font-semibold text-[#2B1D2B]">
                No score calculated
              </p>
              <p className="mt-1 max-w-md text-xs leading-5 text-[#765F76]">
                Select a lead to view its weighted score, factor breakdown,
                strengths, missing information, and recommended next action.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-col gap-4 border-b border-[#E9DCD5] pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-[#2B1D2B]">
                      Scoring result
                    </h3>
                    <span
                      className={`rounded-full px-3 py-0.5 text-xs font-semibold ${categoryBadgeStyles[result.result.category]}`}
                    >
                      {result.result.category}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#765F76]">
                    Saved to the lead&apos;s scoring history
                    {result.method ? ` · Method: ${result.method}` : ""}.
                  </p>
                </div>

                <div className="flex items-center gap-3 self-start rounded-2xl border border-[#E9DCD5] bg-[#F8F4E9]/70 px-4 py-2.5 sm:self-auto">
                  <svg
                    width="76"
                    height="76"
                    viewBox="0 0 80 80"
                    className="-rotate-90 shrink-0"
                    aria-hidden="true"
                  >
                    <circle
                      cx="40"
                      cy="40"
                      r={gaugeRadius}
                      fill="none"
                      stroke="var(--vd-border)"
                      strokeWidth="7"
                    />
                    <circle
                      cx="40"
                      cy="40"
                      r={gaugeRadius}
                      fill="none"
                      stroke={scoreStroke}
                      strokeWidth="7"
                      strokeLinecap="round"
                      strokeDasharray={gaugeCircumference}
                      strokeDashoffset={gaugeDashOffset}
                    />
                  </svg>
                  <div>
                    <div className="flex items-baseline gap-1.5">
                      <span
                        className={`text-3xl font-bold tracking-tight ${scoreTextClass}`}
                      >
                        {result.result.score}
                      </span>
                      <span className="text-xs font-medium text-[#765F76]">
                        / 100
                      </span>
                    </div>
                    <p className="text-[11px] font-medium text-[#765F76]">
                      Qualification score
                    </p>
                  </div>
                </div>
              </div>

              <p className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/65 p-3.5 text-sm leading-6 text-[#2B1D2B]">
                {result.result.explanation}
              </p>

              <div>
                <h4 className="mb-3 text-sm font-semibold text-[#502D55]">
                  Weighted factor breakdown
                </h4>
                <div className="space-y-3.5">
                  {result.result.factors.map((factor) => {
                    const pct = factor.max_score
                      ? Math.round((factor.score / factor.max_score) * 100)
                      : 0;
                    const barColor =
                      pct >= 75
                        ? "bg-[#502D55]"
                        : pct >= 45
                          ? "bg-[#935073]"
                          : "bg-[#F6DBC0]";
                    return (
                      <div
                        key={factor.name}
                        className="rounded-xl border border-[#E9DCD5]/80 bg-[#FFFCF7] p-3.5"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                          <span className="font-semibold text-[#2B1D2B]">
                            {factor.name}
                          </span>
                          <span className="shrink-0 rounded-full bg-[#EADBE7]/75 px-2.5 py-0.5 text-xs font-semibold text-[#502D55]">
                            {factor.score}/{factor.max_score}
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-[#E9DCD5]/75">
                          <div
                            className={`h-full rounded-full transition-all ${barColor}`}
                            style={{
                              width: `${Math.min(100, Math.max(0, pct))}%`,
                            }}
                          />
                        </div>
                        <p className="mt-1.5 text-xs leading-5 text-[#765F76]">
                          {factor.explanation}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/45 p-3.5">
                  <h4 className="mb-2 text-sm font-semibold text-[#502D55]">
                    Strengths
                  </h4>
                  {result.result.strengths.length ? (
                    <ul className="space-y-2 text-sm text-[#2B1D2B]">
                      {result.result.strengths.map((strength) => (
                        <li key={strength} className="flex gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#502D55]" />
                          <span>{strength}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-[#765F76]">
                      No strong qualification factors are recorded yet.
                    </p>
                  )}
                </div>
                <div className="rounded-xl border border-[#EADBE7] bg-[#EADBE7]/45 p-3.5">
                  <h4 className="mb-2 text-sm font-semibold text-[#502D55]">
                    Missing information
                  </h4>
                  {result.result.missing_information.length ? (
                    <ul className="space-y-2 text-sm text-[#2B1D2B]">
                      {result.result.missing_information.map((item) => (
                        <li key={item} className="flex gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#935073]" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-[#765F76]">
                      The available baseline fields are complete.
                    </p>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[#E9DCD5] bg-[#EADBE7]/55 p-4">
                <h4 className="text-sm font-semibold text-[#502D55]">
                  Recommended next action
                </h4>
                <p className="mt-1 text-sm leading-6 text-[#2B1D2B]">
                  {result.result.recommended_next_action}
                </p>
              </div>
              <p className="text-xs leading-5 text-[#765F76]">
                {result.result.score_note}
              </p>
            </div>
          )}
        </section>
      </div>

      {sessionScores.length > 0 && (
        <section className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[#2B1D2B]">
                Session score comparison
              </h3>
              <p className="mt-0.5 text-xs text-[#765F76]">
                Ranked leads calculated during this session ({sessionScores.length}{" "}
                scored)
              </p>
            </div>
            <select
              aria-label="Filter calculated scores by priority tier"
              value={categoryFilter}
              onChange={(event) =>
                setCategoryFilter(
                  event.target.value as "ALL" | "Hot" | "Warm" | "Cold",
                )
              }
              className="violet-dusk-input h-9 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 text-xs text-[#2B1D2B] outline-none focus:border-[#935073]"
            >
              <option value="ALL">All priority tiers</option>
              <option value="Hot">Hot</option>
              <option value="Warm">Warm</option>
              <option value="Cold">Cold</option>
            </select>
          </div>

          {rankedSessionScores.length === 0 ? (
            <p className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/60 p-3 text-xs text-[#765F76]">
              No calculated scores match this priority tier filter.
            </p>
          ) : (
            <>
              <div className="space-y-2.5 sm:hidden">
                {rankedSessionScores.map((entry, index) => (
                  <div
                    key={`mobile-${entry.leadId}`}
                    className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/60 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#765F76]">
                          Rank #{index + 1}
                        </p>
                        <p className="truncate text-sm font-semibold text-[#2B1D2B]">
                          {entry.leadName}
                        </p>
                        <p className="truncate text-xs text-[#765F76]">
                          {entry.companyName || "—"}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${categoryBadgeStyles[entry.response.result.category]}`}
                      >
                        {entry.response.result.category}
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#E9DCD5]/70 pt-2">
                      <span className="text-xs font-semibold text-[#502D55]">
                        Score: {entry.response.result.score} / 100
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedLeadId(entry.leadId);
                          setResult(entry.response);
                          setError("");
                        }}
                        className="rounded-lg border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-1.5 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED]"
                      >
                        View breakdown
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto rounded-xl border border-[#E9DCD5] sm:block">
                <table className="min-w-full divide-y divide-[#E9DCD5] text-left text-sm">
                <thead className="bg-[#EADBE7]/55 text-xs font-semibold text-[#502D55]">
                  <tr>
                    <th className="px-4 py-2.5">Rank</th>
                    <th className="px-4 py-2.5">Lead</th>
                    <th className="px-4 py-2.5">Company</th>
                    <th className="px-4 py-2.5">Score</th>
                    <th className="px-4 py-2.5">Priority</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E9DCD5]/70 bg-[#FFFCF7] text-[#2B1D2B]">
                  {rankedSessionScores.map((entry, index) => (
                    <tr
                      key={entry.leadId}
                      className="transition hover:bg-[#F0E5ED]/60"
                    >
                      <td className="px-4 py-2.5 text-xs font-semibold text-[#765F76]">
                        #{index + 1}
                      </td>
                      <td className="px-4 py-2.5 font-medium">
                        {entry.leadName}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#765F76]">
                        {entry.companyName || "—"}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-[#502D55]">
                        {entry.response.result.score} / 100
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${categoryBadgeStyles[entry.response.result.category]}`}
                        >
                          {entry.response.result.category}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLeadId(entry.leadId);
                            setResult(entry.response);
                            setError("");
                          }}
                          className="rounded-lg border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 py-1 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED]"
                        >
                          View breakdown
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
