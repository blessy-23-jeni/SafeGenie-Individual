import {
  AlertCircle,
  BrainCircuit,
  Building2,
  LoaderCircle,
  Sparkles,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  analyzeSavedCompany,
  generateLeadInsight,
  getLeadInsights,
  type CompanyAnalysisResponse,
  type LeadInsightHistoryItem,
} from "../services/aiService";
import type { Lead } from "../services/leadService";
import type { Company } from "../services/platformService";
import LeadSelect from "./LeadSelect";

const fieldClasses =
  "violet-dusk-input w-full rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-2.5 text-sm text-[#2B1D2B] outline-none placeholder:text-[#765F76] focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]";

interface LeadIntelligencePageProps {
  leads: Lead[];
  companies?: Company[];
  selectedCompanyId?: string;
  searchQuery?: string;
  onRefresh?: () => void;
}

function BulletList({
  items,
  dotColor = "#935073",
}: {
  items: string[];
  dotColor?: string;
}) {
  return (
    <ul className="space-y-2 text-sm text-[#2B1D2B]">
      {items.map((item, index) => (
        <li key={`${index}-${item}`} className="flex gap-2.5">
          <span
            className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: dotColor }}
          />
          <span className="leading-5">{item}</span>
        </li>
      ))}
    </ul>
  );
}

export default function LeadIntelligencePage({
  leads,
  companies = [],
  selectedCompanyId = "",
  searchQuery = "",
  onRefresh = () => {},
}: LeadIntelligencePageProps) {
  const [companyLoading, setCompanyLoading] = useState(false);
  const [companyError, setCompanyError] = useState("");
  const [companyResult, setCompanyResult] =
    useState<CompanyAnalysisResponse | null>(null);

  const [selectedLeadId, setSelectedLeadId] = useState("");
  const [additionalContext, setAdditionalContext] = useState("");
  const [insightLoading, setInsightLoading] = useState(false);
  const [insightError, setInsightError] = useState("");
  const [insights, setInsights] = useState<LeadInsightHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const historyRequestId = useRef(0);

  const selectedCompany = companies.find(
    (company) => company.id === selectedCompanyId,
  );

  const filteredLeads = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return leads;
    return leads.filter((lead) =>
      [
        lead.first_name,
        lead.last_name,
        lead.email,
        lead.company_name,
        lead.job_title ?? "",
      ].some((value) => value.toLowerCase().includes(query)),
    );
  }, [leads, searchQuery]);

  async function submitCompanyAnalysis() {
    if (!selectedCompany) {
      setCompanyError("Select a company before generating company intelligence.");
      return;
    }
    setCompanyLoading(true);
    setCompanyError("");
    setCompanyResult(null);
    try {
      setCompanyResult(await analyzeSavedCompany(selectedCompany.id));
      onRefresh();
    } catch (error) {
      setCompanyError(
        error instanceof Error ? error.message : "Unable to analyze company.",
      );
    } finally {
      setCompanyLoading(false);
    }
  }

  function selectLead(leadId: string) {
    setSelectedLeadId(leadId);
    setInsights([]);
    setHistoryError("");
    const requestId = ++historyRequestId.current;
    if (!leadId) {
      setHistoryLoading(false);
      return;
    }

    setHistoryLoading(true);
    getLeadInsights(leadId)
      .then((history) => {
        if (historyRequestId.current === requestId) {
          setInsights(history);
        }
      })
      .catch((error: unknown) => {
        if (historyRequestId.current === requestId) {
          setHistoryError(
            error instanceof Error
              ? error.message
              : "Unable to load saved insights.",
          );
        }
      })
      .finally(() => {
        if (historyRequestId.current === requestId) {
          setHistoryLoading(false);
        }
      });
  }

  async function submitLeadInsight(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedLeadId) {
      setInsightError("Select a lead before generating insights.");
      return;
    }
    setInsightLoading(true);
    setInsightError("");
    try {
      const result = await generateLeadInsight(
        selectedLeadId,
        additionalContext.trim(),
      );
      setInsights((current) => [
        {
          artifact_id: result.artifact_id,
          insight: result.insight,
          generated_at: result.generated_at,
        },
        ...current,
      ]);
      onRefresh();
    } catch (error) {
      setInsightError(
        error instanceof Error ? error.message : "Unable to generate insight.",
      );
    } finally {
      setInsightLoading(false);
    }
  }

  const latestInsight = insights[0];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold tracking-tight text-[#2B1D2B]">
            Lead Intelligence
          </h2>
          <p className="mt-0.5 text-sm text-[#765F76]">
            Insights grounded in saved company profiles and lead records
          </p>
        </div>

        <div className="inline-flex shrink-0 items-center gap-2 self-start rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3.5 py-2 text-xs font-medium text-[#2B1D2B] shadow-[0_2px_10px_-6px_rgba(80,45,85,0.14)] sm:self-auto">
          <Sparkles size={14} className="text-[#935073]" />
          <span>{selectedCompany ? selectedCompany.company_name : "All Companies"}</span>
          <span className="text-[#E9DCD5]">|</span>
          <span className="text-[#765F76]">{filteredLeads.length} leads</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 2xl:grid-cols-2">
        {/* Left Panel: Company Profile Analysis */}
        <section className="min-w-0 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
          <div className="mb-4 flex items-start gap-3">
            <div className="rounded-xl bg-[#EADBE7]/75 p-2.5 text-[#502D55]">
              <Building2 size={20} />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#2B1D2B]">
                Company profile analysis
              </h3>
              <p className="mt-0.5 text-sm text-[#765F76]">
                Grounded in the information you provide; no website browsing.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {selectedCompany ? (
              <div className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/70 p-3.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-[#2B1D2B]">
                    {selectedCompany.company_name}
                  </p>
                  {selectedCompany.status && (
                    <span className="rounded-full bg-[#EADBE7] px-2.5 py-0.5 text-[11px] font-semibold text-[#502D55]">
                      {selectedCompany.status}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[#765F76]">
                  {selectedCompany.industry || "Industry not provided"} ·{" "}
                  {selectedCompany.company_size || "Company size not provided"}
                </p>
                {selectedCompany.location && (
                  <p className="mt-1 text-xs text-[#765F76]">
                    {selectedCompany.location}
                  </p>
                )}
                {selectedCompany.website && (
                  <p className="mt-1 break-all text-xs font-medium text-[#935073]">
                    {selectedCompany.website}
                  </p>
                )}
                {selectedCompany.contact_person && (
                  <p className="mt-2 text-xs text-[#765F76]">
                    Primary contact: {selectedCompany.contact_person}
                    {selectedCompany.email ? ` · ${selectedCompany.email}` : ""}
                    {selectedCompany.phone ? ` · ${selectedCompany.phone}` : ""}
                  </p>
                )}
                {selectedCompany.employee_count !== null && (
                  <p className="mt-1 text-xs text-[#765F76]">
                    {selectedCompany.employee_count.toLocaleString()} employees
                  </p>
                )}
                {selectedCompany.description && (
                  <p className="mt-2 leading-5 text-[#2B1D2B]">
                    {selectedCompany.description}
                  </p>
                )}
                {selectedCompany.technologies && (
                  <p className="mt-2 text-xs text-[#765F76]">
                    <span className="font-semibold text-[#502D55]">
                      Technologies:
                    </span>{" "}
                    {selectedCompany.technologies}
                  </p>
                )}
                {selectedCompany.business_needs && (
                  <p className="mt-1.5 text-xs text-[#765F76]">
                    <span className="font-semibold text-[#502D55]">
                      Business needs:
                    </span>{" "}
                    {selectedCompany.business_needs}
                  </p>
                )}
              </div>
            ) : (
              <p className="rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/55 p-3.5 text-sm text-[#502D55]">
                Choose a company in the workspace header to analyze its saved
                profile.
              </p>
            )}

            {companyError && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/55 px-3.5 py-2.5 text-sm text-[#502D55]"
              >
                <AlertCircle size={17} className="mt-0.5 shrink-0 text-[#935073]" />
                <span>{companyError}</span>
              </p>
            )}

            <button
              type="button"
              onClick={() => void submitCompanyAnalysis()}
              disabled={companyLoading || !selectedCompany}
              className="flex items-center justify-center gap-2 rounded-xl bg-[#935073] px-4 py-2.5 text-sm font-medium text-white shadow-xs transition hover:bg-[#502D55] disabled:opacity-60"
            >
              {companyLoading ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : (
                <Sparkles size={16} />
              )}
              {companyLoading ? "Analyzing..." : "Analyze company"}
            </button>
          </div>

          {companyResult ? (
            <div className="mt-5 space-y-4 border-t border-[#E9DCD5] pt-4">
              <p className="rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/45 px-3 py-2 text-xs leading-5 text-[#502D55]">
                {companyResult.notice}
              </p>

              <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/65 p-3.5">
                <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#765F76]">
                  User-provided information
                </h4>
                <p className="text-sm font-medium text-[#2B1D2B]">
                  {companyResult.profile.company_name} ·{" "}
                  {companyResult.profile.industry || "Industry not provided"}
                </p>
                {companyResult.profile.website && (
                  <p className="mt-1 break-all text-xs text-[#935073]">
                    {companyResult.profile.website}
                  </p>
                )}
                {companyResult.profile.description && (
                  <p className="mt-2 text-sm text-[#765F76]">
                    {companyResult.profile.description}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <h4 className="text-sm font-semibold text-[#502D55]">
                  AI-generated analysis
                </h4>
                <p className="text-sm leading-6 text-[#2B1D2B]">
                  {companyResult.analysis.overview}
                </p>
              </div>

              <div className="space-y-1.5">
                <h5 className="text-sm font-semibold text-[#502D55]">
                  Industry analysis
                </h5>
                <p className="text-sm leading-6 text-[#2B1D2B]">
                  {companyResult.analysis.industry_analysis}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/50 p-3.5">
                  <h5 className="mb-2 text-sm font-semibold text-[#502D55]">
                    Potential business needs
                  </h5>
                  <BulletList
                    items={companyResult.analysis.potential_business_needs}
                    dotColor="var(--vd-bullet-deep)"
                  />
                </div>
                <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/50 p-3.5">
                  <h5 className="mb-2 text-sm font-semibold text-[#502D55]">
                    Risks and customer challenges to validate
                  </h5>
                  <BulletList
                    items={companyResult.analysis.possible_customer_challenges}
                    dotColor="var(--vd-bullet-plum)"
                  />
                </div>
                <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/50 p-3.5">
                  <h5 className="mb-2 text-sm font-semibold text-[#502D55]">
                    Potential sales opportunities
                  </h5>
                  <BulletList
                    items={companyResult.analysis.potential_sales_opportunities}
                    dotColor="var(--vd-bullet-deep)"
                  />
                </div>
                <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#EADBE7]/35 p-3.5">
                  <h5 className="mb-2 text-sm font-semibold text-[#502D55]">
                    Recommended next actions
                  </h5>
                  <BulletList
                    items={companyResult.analysis.recommended_next_actions}
                    dotColor="var(--vd-bullet-plum)"
                  />
                  <p className="mt-2.5 text-sm leading-6 text-[#2B1D2B]">
                    {companyResult.analysis.suggested_sales_approach}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            !companyLoading &&
            !companyError && (
              <p className="mt-4 rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/60 p-3.5 text-sm text-[#765F76]">
                Company analysis will appear here after it is generated.
              </p>
            )
          )}
        </section>

        {/* Right Panel: Individual Lead Insights */}
        <section className="min-w-0 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
          <div className="mb-4 flex items-start gap-3">
            <div className="rounded-xl bg-[#F6DBC0]/75 p-2.5 text-[#502D55]">
              <BrainCircuit size={20} />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#2B1D2B]">
                Individual lead insights
              </h3>
              <p className="mt-0.5 text-sm text-[#765F76]">
                Suggestions are saved to the selected lead&apos;s history.
              </p>
            </div>
          </div>

          <form onSubmit={submitLeadInsight} className="space-y-3">
            <LeadSelect
              leads={filteredLeads}
              value={selectedLeadId}
              onChange={selectLead}
              labelClassName="block space-y-1.5 text-sm font-medium text-[#2B1D2B]"
              selectClassName={fieldClasses}
              emptyHintClassName="block text-xs font-normal text-[#935073]"
            />
            <label className="block space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              Additional context (optional)
              <textarea
                rows={3}
                maxLength={3000}
                placeholder="Share verified needs, timing, or other relevant context."
                value={additionalContext}
                onChange={(event) => setAdditionalContext(event.target.value)}
                className={fieldClasses}
              />
            </label>

            {insightError && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/55 px-3.5 py-2.5 text-sm text-[#502D55]"
              >
                <AlertCircle size={17} className="mt-0.5 shrink-0 text-[#935073]" />
                <span>{insightError}</span>
              </p>
            )}

            <button
              type="submit"
              disabled={insightLoading || !filteredLeads.length}
              className="flex items-center justify-center gap-2 rounded-xl bg-[#935073] px-4 py-2.5 text-sm font-medium text-white shadow-xs transition hover:bg-[#502D55] disabled:opacity-60"
            >
              {insightLoading ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : (
                <Sparkles size={16} />
              )}
              {insightLoading ? "Generating..." : "Generate lead insights"}
            </button>
          </form>

          <div className="mt-5 border-t border-[#E9DCD5] pt-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-semibold text-[#2B1D2B]">
                  Saved insights
                </h4>
                {insights.length > 0 && (
                  <span className="rounded-full bg-[#EADBE7] px-2 py-0.5 text-[11px] font-semibold text-[#502D55]">
                    {insights.length}
                  </span>
                )}
              </div>
              {historyLoading && (
                <LoaderCircle
                  size={16}
                  className="animate-spin text-[#935073]"
                />
              )}
            </div>

            {historyError && (
              <p
                role="alert"
                className="mb-3 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/55 px-3.5 py-2 text-sm text-[#502D55]"
              >
                {historyError}
              </p>
            )}

            {!selectedLeadId ? (
              <p className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/60 p-3.5 text-sm text-[#765F76]">
                Select a lead to view saved insights.
              </p>
            ) : !historyLoading && insights.length === 0 ? (
              <p className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/60 p-3.5 text-sm text-[#765F76]">
                No saved insights for this lead yet.
              </p>
            ) : (
              latestInsight && (
                <div className="space-y-4">
                  <p className="text-xs font-medium text-[#765F76]">
                    Generated{" "}
                    {new Date(latestInsight.generated_at).toLocaleString()}
                  </p>

                  <div>
                    <h5 className="text-sm font-semibold text-[#502D55]">
                      Summary
                    </h5>
                    <p className="mt-1 text-sm leading-6 text-[#2B1D2B]">
                      {latestInsight.insight.summary}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/50 p-3.5">
                      <h5 className="mb-2 text-sm font-semibold text-[#502D55]">
                        Potential business needs
                      </h5>
                      <BulletList
                        items={latestInsight.insight.potential_business_needs}
                        dotColor="var(--vd-bullet-deep)"
                      />
                    </div>
                    <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/50 p-3.5">
                      <h5 className="mb-2 text-sm font-semibold text-[#502D55]">
                        Qualification insights
                      </h5>
                      <BulletList
                        items={latestInsight.insight.qualification_insights}
                        dotColor="var(--vd-bullet-plum)"
                      />
                    </div>
                    <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/50 p-3.5">
                      <h5 className="mb-2 text-sm font-semibold text-[#502D55]">
                        Potential sales opportunities
                      </h5>
                      <BulletList
                        items={
                          latestInsight.insight.potential_sales_opportunities
                        }
                        dotColor="var(--vd-bullet-deep)"
                      />
                    </div>
                    <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/50 p-3.5">
                      <h5 className="mb-2 text-sm font-semibold text-[#502D55]">
                        Risks and challenges to validate
                      </h5>
                      <BulletList
                        items={latestInsight.insight.possible_challenges}
                        dotColor="var(--vd-bullet-plum)"
                      />
                    </div>
                    <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/50 p-3.5 sm:col-span-2">
                      <h5 className="mb-1.5 text-sm font-semibold text-[#502D55]">
                        Suggested approach
                      </h5>
                      <p className="text-sm leading-6 text-[#2B1D2B]">
                        {latestInsight.insight.suggested_approach}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#E9DCD5] bg-[#EADBE7]/55 p-4">
                    <h5 className="text-sm font-semibold text-[#502D55]">
                      Recommended next action
                    </h5>
                    <p className="mt-1 text-sm leading-5 text-[#2B1D2B]">
                      {latestInsight.insight.recommended_next_action}
                    </p>
                  </div>
                </div>
              )
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
