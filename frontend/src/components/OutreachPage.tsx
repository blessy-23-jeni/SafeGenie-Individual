import {
  AlertCircle,
  Check,
  Clipboard,
  LoaderCircle,
  Mail,
  RefreshCw,
  Save,
  Send,
  Sparkles,
} from "lucide-react";
import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  generateEmailDraft,
  getEmailHistory,
  generateOutreachRecommendations,
  updateEmailDraft,
  type EmailDraftResponse,
  type OutreachRecommendationResponse,
} from "../services/aiService";
import type { Lead } from "../services/leadService";
import type { Company } from "../services/platformService";
import LeadSelect from "./LeadSelect";

const fieldClasses =
  "violet-dusk-input w-full rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-2.5 text-sm text-[#2B1D2B] outline-none placeholder:text-[#765F76] focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]";

interface OutreachPageProps {
  leads: Lead[];
  companies?: Company[];
  selectedCompanyId?: string;
  searchQuery?: string;
  onRefresh?: () => void;
}

export default function OutreachPage({
  leads,
  companies = [],
  selectedCompanyId = "",
  searchQuery = "",
  onRefresh = () => {},
}: OutreachPageProps) {
  const [selectedLeadId, setSelectedLeadId] = useState("");
  const [industry, setIndustry] = useState("");
  const [purpose, setPurpose] = useState("");
  const [emailContext, setEmailContext] = useState("");
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [draft, setDraft] = useState<EmailDraftResponse | null>(null);
  const [draftDirty, setDraftDirty] = useState(false);
  const [copyMessage, setCopyMessage] = useState("");
  const [emailHistory, setEmailHistory] = useState<EmailDraftResponse[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");

  const [recommendationIndustry, setRecommendationIndustry] = useState("");
  const [engagementContext, setEngagementContext] = useState("");
  const [recommendationLoading, setRecommendationLoading] = useState(false);
  const [recommendationError, setRecommendationError] = useState("");
  const [recommendation, setRecommendation] =
    useState<OutreachRecommendationResponse | null>(null);

  const selectedCompany = useMemo(
    () => companies.find((company) => company.id === selectedCompanyId),
    [companies, selectedCompanyId],
  );

  const filteredLeads = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return leads;
    const companyLookup = new Map(
      companies.map((company) => [company.id, company.company_name]),
    );
    return leads.filter((lead) => {
      const companyName = lead.company_id
        ? (companyLookup.get(lead.company_id) ?? lead.company_name)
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
  }, [leads, companies, searchQuery]);

  function changeLead(leadId: string) {
    setSelectedLeadId(leadId);
    setDraft(null);
    setDraftDirty(false);
    setRecommendation(null);
    setEmailError("");
    setRecommendationError("");
    setEmailHistory([]);
    setHistoryError("");
    const company = companies.find(
      (item) => item.id === leads.find((lead) => lead.id === leadId)?.company_id,
    );
    setIndustry(company?.industry ?? "");
    setRecommendationIndustry(company?.industry ?? "");
    if (leadId) {
      setHistoryLoading(true);
      getEmailHistory(leadId)
        .then(setEmailHistory)
        .catch((error: unknown) =>
          setHistoryError(
            error instanceof Error ? error.message : "Unable to load email history.",
          ),
        )
        .finally(() => setHistoryLoading(false));
    } else {
      setHistoryLoading(false);
    }
  }

  async function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedLeadId) {
      setEmailError("Select a lead before generating an email.");
      return;
    }

    setEmailLoading(true);
    setEmailError("");
    setCopyMessage("");
    try {
      const generated = await generateEmailDraft({
        lead_id: selectedLeadId,
        company_id: selectedCompanyId || undefined,
        industry: industry.trim() || undefined,
        purpose: purpose.trim(),
        additional_context: emailContext.trim() || undefined,
      });
      setDraft(generated);
      setDraftDirty(false);
      setEmailHistory((current) => [generated, ...current]);
      onRefresh();
    } catch (error) {
      setEmailError(
        error instanceof Error ? error.message : "Unable to generate email.",
      );
    } finally {
      setEmailLoading(false);
    }
  }

  function updateEmailField(
    field: keyof EmailDraftResponse["email"],
    value: string,
  ) {
    setDraft((current) =>
      current
        ? { ...current, email: { ...current.email, [field]: value } }
        : current,
    );
    setDraftDirty(true);
    setCopyMessage("");
  }

  async function saveDraft() {
    if (!draft) return;
    setEmailSaving(true);
    setEmailError("");
    try {
      const saved = await updateEmailDraft(draft.draft_id, draft.email);
      setDraft(saved);
      setDraftDirty(false);
      setEmailHistory((current) =>
        current.map((item) =>
          item.draft_id === saved.draft_id ? saved : item,
        ),
      );
    } catch (error) {
      setEmailError(
        error instanceof Error ? error.message : "Unable to save email changes.",
      );
    } finally {
      setEmailSaving(false);
    }
  }

  async function copyToClipboard(label: string, value: string) {
    setCopyMessage("");
    try {
      if (!navigator.clipboard) {
        throw new Error("Clipboard access is unavailable in this browser context.");
      }
      await navigator.clipboard.writeText(value);
      setCopyMessage(`${label} copied.`);
    } catch (error) {
      setCopyMessage(
        error instanceof Error ? error.message : "Unable to copy content.",
      );
    }
  }

  async function submitRecommendation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedLeadId) {
      setRecommendationError("Select a lead before requesting recommendations.");
      return;
    }
    setRecommendationLoading(true);
    setRecommendationError("");
    setRecommendation(null);
    try {
      const result = await generateOutreachRecommendations(selectedLeadId, {
        industry: recommendationIndustry.trim() || undefined,
        engagement_context: engagementContext.trim() || undefined,
      });
      setRecommendation(result);
    } catch (error) {
      setRecommendationError(
        error instanceof Error
          ? error.message
          : "Unable to generate recommendations.",
      );
    } finally {
      setRecommendationLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold tracking-tight text-[#2B1D2B]">
            AI Outreach
          </h2>
          <p className="mt-0.5 text-sm text-[#765F76]">
            Draft personalized outreach emails, refine saved drafts, and review
            verified channel recommendations
          </p>
        </div>

        <div className="inline-flex shrink-0 items-center gap-2 self-start rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3.5 py-2 text-xs font-medium text-[#2B1D2B] shadow-[0_2px_10px_-6px_rgba(80,45,85,0.14)] sm:self-auto">
          <Mail size={14} className="text-[#935073]" />
          <span>
            {selectedCompany ? selectedCompany.company_name : "All Companies"}
          </span>
          <span className="text-[#E9DCD5]">|</span>
          <span className="text-[#765F76]">{filteredLeads.length} leads</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 2xl:grid-cols-2">
        <section className="min-w-0 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
          <div className="mb-4 flex items-start gap-3">
            <div className="rounded-xl bg-[#EADBE7]/75 p-2.5 text-[#502D55]">
              <Mail size={20} />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#2B1D2B]">
                Personalized email
              </h3>
              <p className="mt-0.5 text-sm text-[#765F76]">
                Generate a draft, edit it, then save it to PostgreSQL.
              </p>
            </div>
          </div>

          <form onSubmit={submitEmail} className="space-y-3">
            <LeadSelect
              leads={filteredLeads}
              value={selectedLeadId}
              onChange={changeLead}
              labelClassName="block space-y-1.5 text-sm font-medium text-[#2B1D2B]"
              selectClassName={fieldClasses}
              emptyHintClassName="block text-xs font-normal text-[#935073]"
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm font-medium text-[#2B1D2B]">
                Company industry
                <input
                  maxLength={120}
                  placeholder="Uses the saved company profile"
                  value={industry}
                  onChange={(event) => setIndustry(event.target.value)}
                  className={fieldClasses}
                />
              </label>
              <label className="space-y-1.5 text-sm font-medium text-[#2B1D2B]">
                Email purpose *
                <input
                  required
                  maxLength={200}
                  placeholder="e.g. introductory meeting"
                  value={purpose}
                  onChange={(event) => setPurpose(event.target.value)}
                  className={fieldClasses}
                />
              </label>
            </div>
            <label className="block space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              Additional context (optional)
              <textarea
                rows={3}
                maxLength={3000}
                placeholder="Include relevant goals, timing, or meeting notes."
                value={emailContext}
                onChange={(event) => setEmailContext(event.target.value)}
                className={fieldClasses}
              />
            </label>
            {emailError && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/55 px-3.5 py-2.5 text-sm text-[#502D55]"
              >
                <AlertCircle
                  size={17}
                  className="mt-0.5 shrink-0 text-[#935073]"
                />
                <span>{emailError}</span>
              </p>
            )}
            <button
              type="submit"
              disabled={emailLoading || !filteredLeads.length}
              className="flex items-center justify-center gap-2 rounded-xl bg-[#935073] px-4 py-2.5 text-sm font-medium text-white shadow-xs transition hover:bg-[#502D55] disabled:opacity-60"
            >
              {emailLoading ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : draft ? (
                <RefreshCw size={16} />
              ) : (
                <Send size={16} />
              )}
              {emailLoading
                ? "Generating..."
                : draft
                  ? "Regenerate email"
                  : "Generate email"}
            </button>
          </form>

          {draft && (
            <div className="mt-5 space-y-3 border-t border-[#E9DCD5] pt-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-semibold text-[#2B1D2B]">
                    Editable email draft
                  </h4>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      draftDirty
                        ? "bg-[#F6DBC0] text-[#502D55]"
                        : "bg-[#EADBE7] text-[#502D55]"
                    }`}
                  >
                    {draftDirty ? "Unsaved edits" : "Saved"}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void copyToClipboard(
                        "Subject and body",
                        `Subject: ${draft.email.subject}\n\n${draft.email.body}`,
                      )
                    }
                    className="flex items-center gap-1.5 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-1.5 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED]"
                  >
                    <Clipboard size={14} />
                    Copy subject + body
                  </button>
                  <button
                    type="button"
                    disabled={!draftDirty || emailSaving}
                    onClick={() => void saveDraft()}
                    className="flex items-center gap-1.5 rounded-xl bg-[#502D55] px-3 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-[#935073] disabled:opacity-50"
                  >
                    {emailSaving ? (
                      <LoaderCircle size={14} className="animate-spin" />
                    ) : (
                      <Save size={14} />
                    )}
                    {emailSaving ? "Saving..." : "Save edits"}
                  </button>
                </div>
              </div>
              <p className="rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/45 px-3 py-2 text-xs leading-5 text-[#502D55]">
                {draft.notice}
              </p>
              <div className="space-y-3 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/55 p-3.5">
                <label className="block space-y-1.5 text-sm font-medium text-[#2B1D2B]">
                  Subject
                  <input
                    maxLength={300}
                    value={draft.email.subject}
                    onChange={(event) =>
                      updateEmailField("subject", event.target.value)
                    }
                    className={fieldClasses}
                  />
                </label>
                <label className="block space-y-1.5 text-sm font-medium text-[#2B1D2B]">
                  Email body
                  <textarea
                    rows={7}
                    maxLength={6000}
                    value={draft.email.body}
                    onChange={(event) =>
                      updateEmailField("body", event.target.value)
                    }
                    className={fieldClasses}
                  />
                </label>
                <label className="block space-y-1.5 text-sm font-medium text-[#2B1D2B]">
                  Call to action
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={draft.email.call_to_action}
                    onChange={(event) =>
                      updateEmailField("call_to_action", event.target.value)
                    }
                    className={fieldClasses}
                  />
                </label>
                <label className="block space-y-1.5 text-sm font-medium text-[#2B1D2B]">
                  Suggested follow-up
                  <textarea
                    rows={3}
                    maxLength={3000}
                    value={draft.email.follow_up_message}
                    onChange={(event) =>
                      updateEmailField("follow_up_message", event.target.value)
                    }
                    className={fieldClasses}
                  />
                </label>
              </div>
              {copyMessage && (
                <p
                  role="status"
                  className="flex items-center gap-1.5 rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/45 px-3 py-2 text-xs font-medium text-[#502D55]"
                >
                  <Check size={15} className="text-[#935073]" />
                  {copyMessage}
                </p>
              )}
            </div>
          )}

          {historyError && (
            <p
              role="alert"
              className="mt-3 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/55 px-3.5 py-2 text-xs text-[#502D55]"
            >
              {historyError}
            </p>
          )}

          <div className="mt-5 border-t border-[#E9DCD5] pt-4">
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h5 className="text-sm font-semibold text-[#2B1D2B]">
                  Generated email history
                </h5>
                {emailHistory.length > 0 && (
                  <span className="rounded-full bg-[#EADBE7] px-2 py-0.5 text-[11px] font-semibold text-[#502D55]">
                    {emailHistory.length}
                  </span>
                )}
              </div>
              {historyLoading && (
                <LoaderCircle
                  size={15}
                  className="animate-spin text-[#935073]"
                />
              )}
            </div>

            {!selectedLeadId ? (
              <p className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/60 p-3 text-xs text-[#765F76]">
                Select a lead to view saved drafts.
              </p>
            ) : historyLoading ? (
              <p className="flex items-center gap-2 py-2 text-xs text-[#765F76]">
                <LoaderCircle
                  size={14}
                  className="animate-spin text-[#935073]"
                />
                Loading saved drafts...
              </p>
            ) : emailHistory.length === 0 ? (
              <p className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/60 p-3 text-xs text-[#765F76]">
                No drafts saved for this lead yet.
              </p>
            ) : (
              <div className="max-h-36 space-y-1.5 overflow-y-auto pr-0.5">
                {emailHistory.map((item) => {
                  const isActive = draft?.draft_id === item.draft_id;
                  return (
                    <button
                      key={item.draft_id}
                      type="button"
                      onClick={() => {
                        setDraft(item);
                        setDraftDirty(false);
                        setCopyMessage("");
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                        isActive
                          ? "border-[#935073] bg-[#EADBE7]/50 text-[#2B1D2B]"
                          : "border-[#E9DCD5] bg-[#FFFCF7] text-[#2B1D2B] hover:bg-[#F0E5ED]"
                      }`}
                    >
                      <span className="truncate font-medium">
                        {item.email.subject}
                      </span>
                      <span className="shrink-0 text-[#765F76]">
                        {new Date(item.generated_at).toLocaleDateString()}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <section className="min-w-0 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
          <div className="mb-4 flex items-start gap-3">
            <div className="rounded-xl bg-[#F6DBC0]/75 p-2.5 text-[#502D55]">
              <Send size={20} />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#2B1D2B]">
                Outreach recommendations
              </h3>
              <p className="mt-0.5 text-sm text-[#765F76]">
                No engagement history is assumed or fabricated.
              </p>
            </div>
          </div>

          <form onSubmit={submitRecommendation} className="space-y-3">
            <LeadSelect
              leads={filteredLeads}
              value={selectedLeadId}
              onChange={changeLead}
              labelClassName="block space-y-1.5 text-sm font-medium text-[#2B1D2B]"
              selectClassName={fieldClasses}
              emptyHintClassName="block text-xs font-normal text-[#935073]"
            />
            <label className="block space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              Industry (optional)
              <input
                maxLength={120}
                placeholder="Uses the saved company profile"
                value={recommendationIndustry}
                onChange={(event) =>
                  setRecommendationIndustry(event.target.value)
                }
                className={fieldClasses}
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium text-[#2B1D2B]">
              Verified engagement context (optional)
              <textarea
                rows={3}
                maxLength={3000}
                placeholder="Only include responses or interactions you can verify."
                value={engagementContext}
                onChange={(event) => setEngagementContext(event.target.value)}
                className={fieldClasses}
              />
            </label>
            {recommendationError && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/55 px-3.5 py-2.5 text-sm text-[#502D55]"
              >
                <AlertCircle
                  size={17}
                  className="mt-0.5 shrink-0 text-[#935073]"
                />
                <span>{recommendationError}</span>
              </p>
            )}
            <button
              type="submit"
              disabled={recommendationLoading || !filteredLeads.length}
              className="flex items-center justify-center gap-2 rounded-xl bg-[#502D55] px-4 py-2.5 text-sm font-medium text-white shadow-xs transition hover:bg-[#935073] disabled:opacity-60"
            >
              {recommendationLoading ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : (
                <Sparkles size={16} />
              )}
              {recommendationLoading
                ? "Generating..."
                : "Generate recommendations"}
            </button>
          </form>

          {recommendation ? (
            <div className="mt-5 space-y-3.5 border-t border-[#E9DCD5] pt-4">
              <p className="rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/45 px-3 py-2 text-xs leading-5 text-[#502D55]">
                {recommendation.notice}
              </p>
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E9DCD5] bg-[#EADBE7]/60 px-3.5 py-3">
                <span className="text-sm font-semibold text-[#502D55]">
                  Suggested channel
                </span>
                <span className="rounded-full bg-[#502D55] px-3 py-1 text-xs font-semibold text-white">
                  {recommendation.recommendation.recommended_channel}
                </span>
              </div>
              <RecommendationItem
                title="Suggested outreach approach"
                content={recommendation.recommendation.suggested_approach}
              />
              <RecommendationItem
                title="Personalized message strategy"
                content={
                  recommendation.recommendation.personalized_message_strategy
                }
              />
              <RecommendationItem
                title="Recommended next action"
                content={recommendation.recommendation.recommended_next_action}
              />
              <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#FFFCF7] p-3.5">
                <h4 className="mb-2 text-sm font-semibold text-[#2B1D2B]">
                  Engagement improvement suggestions
                </h4>
                <ul className="space-y-2 text-sm text-[#2B1D2B]">
                  {recommendation.recommendation.engagement_improvement_suggestions.map(
                    (suggestion, index) => (
                      <li key={`${index}-${suggestion}`} className="flex gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#935073]" />
                        <span>{suggestion}</span>
                      </li>
                    ),
                  )}
                </ul>
              </div>
            </div>
          ) : (
            !recommendationLoading && (
              <div className="mt-5 rounded-xl border border-dashed border-[#E9DCD5] bg-[#F8F4E9]/55 p-4 text-xs leading-5 text-[#765F76]">
                Select a lead and generate channel and outreach strategy
                recommendations grounded in saved CRM context.
              </div>
            )
          )}
        </section>
      </div>
    </div>
  );
}

function RecommendationItem({
  title,
  content,
}: {
  title: string;
  content: string;
}) {
  return (
    <div className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/65 p-3.5">
      <h4 className="text-sm font-semibold text-[#2B1D2B]">{title}</h4>
      <p className="mt-1 text-sm leading-6 text-[#2B1D2B]">{content}</p>
    </div>
  );
}
