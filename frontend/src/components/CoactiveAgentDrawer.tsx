import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  LoaderCircle,
  Maximize2,
  Minimize2,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  confirmAgentAction,
  sendAgentChat,
} from "../services/agentService";
import type {
  AgentProactiveBrief,
  AgentProactiveInsight,
  AgentProposedAction,
  WorkspacePageId,
} from "../services/agentService";

interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  content: string;
  factualHighlights?: string[];
  recommendedNextSteps?: string[];
  suggestedQuestions?: string[];
  proposedActions?: AgentProposedAction[];
  notice?: string;
  timestamp: string;
}

interface ActionExecutionState {
  status: "idle" | "submitting" | "confirmed" | "dismissed" | "error";
  message?: string;
}

interface CoactiveAgentDrawerProps {
  open: boolean;
  onClose: () => void;
  userId: string;
  userName: string;
  activePage: WorkspacePageId;
  selectedCompanyId: string;
  onNavigatePage: (page: WorkspacePageId) => void;
  onWorkspaceMutated: () => Promise<void> | void;
  brief: AgentProactiveBrief | null;
  briefLoading: boolean;
  briefError: string;
  onReloadBrief: () => Promise<void> | void;
}

const SOURCE_BADGE_STYLES: Record<AgentProactiveInsight["source_label"], string> = {
  "Live CRM Data": "border-[#E9DCD5] bg-[#EADBE7]/75 text-[#502D55]",
  "Sales Dataset": "border-[#E9DCD5] bg-[#F6DBC0]/70 text-[#2B1D2B]",
  "AI Recommendation": "border-[#935073]/30 bg-[#935073]/12 text-[#935073]",
};

const SEVERITY_DOT_STYLES: Record<AgentProactiveInsight["severity"], string> = {
  high: "bg-[#935073]",
  medium: "bg-[#C87D55]",
  low: "bg-[#502D55]/55",
};

const ACTION_TYPE_LABELS: Record<AgentProposedAction["action_type"], string> = {
  UPDATE_LEAD_STATUS: "Lead Status Update",
  CREATE_ACTION_ITEM: "New Follow-up Task",
  COMPLETE_ACTION_ITEM: "Complete Action Item",
  SCHEDULE_FOLLOW_UP: "Schedule Follow-up",
  NAVIGATE_MODULE: "Open Module",
  DRAFT_OUTREACH_EMAIL: "Save Outreach Draft",
};

export default function CoactiveAgentDrawer({
  open,
  onClose,
  userId,
  userName,
  activePage,
  selectedCompanyId,
  onNavigatePage,
  onWorkspaceMutated,
  brief,
  briefLoading,
  briefError,
  onReloadBrief,
}: CoactiveAgentDrawerProps) {
  const [expanded, setExpanded] = useState(false);
  const [showProactive, setShowProactive] = useState(true);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState("");
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [actionStates, setActionStates] = useState<Record<string, ActionExecutionState>>(
    {},
  );
  const endOfChatRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMessages([]);
    setActionStates({});
    setChatError("");
    setInput("");
  }, [userId]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (open) {
      endOfChatRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, sending, open]);

  const handleSend = useCallback(
    async (questionText?: string) => {
      const prompt = (questionText ?? input).trim();
      if (!prompt || sending) return;

      const userEntry: ChatEntry = {
        id: `user-${Date.now()}`,
        role: "user",
        content: prompt,
        timestamp: new Date().toISOString(),
      };

      const historyPayload = messages.slice(-10).map((msg) => ({
        role: msg.role,
        content: msg.content,
      }));

      setMessages((prev) => [...prev, userEntry]);
      if (!questionText) setInput("");
      setChatError("");
      setSending(true);

      try {
        const response = await sendAgentChat({
          message: prompt,
          history: historyPayload,
          active_page: activePage,
          selected_company_id: selectedCompanyId || undefined,
        });

        const assistantEntry: ChatEntry = {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          content: response.reply,
          factualHighlights: response.factual_highlights,
          recommendedNextSteps: response.recommended_next_steps,
          suggestedQuestions: response.suggested_questions,
          proposedActions: response.proposed_actions,
          notice: response.notice,
          timestamp: response.generated_at,
        };
        setMessages((prev) => [...prev, assistantEntry]);
      } catch (error) {
        setChatError(
          error instanceof Error
            ? error.message
            : "Coactive AI could not respond right now.",
        );
      } finally {
        setSending(false);
      }
    },
    [activePage, input, messages, selectedCompanyId, sending],
  );

  const handleConfirmAction = useCallback(
    async (action: AgentProposedAction) => {
      setActionStates((prev) => ({
        ...prev,
        [action.action_id]: { status: "submitting" },
      }));

      try {
        const result = await confirmAgentAction({
          action_type: action.action_type,
          lead_id: action.lead_id ?? undefined,
          new_status: action.new_status ?? undefined,
          conversation_id: action.conversation_id ?? undefined,
          action_item_id: action.action_item_id ?? undefined,
          action_item_description: action.action_item_description ?? undefined,
          owner: action.owner ?? undefined,
          priority: action.priority ?? undefined,
          due_date: action.due_date ?? undefined,
          followup_title: action.followup_title ?? undefined,
          followup_channel: action.followup_channel ?? undefined,
          followup_scheduled_at: action.followup_scheduled_at ?? undefined,
          followup_notes: action.followup_notes ?? undefined,
          target_page: action.target_page ?? undefined,
          email_purpose: action.email_purpose ?? undefined,
          email_subject: action.email_subject ?? undefined,
          email_body: action.email_body ?? undefined,
          email_call_to_action: action.email_call_to_action ?? undefined,
          email_follow_up_message: action.email_follow_up_message ?? undefined,
        });

        setActionStates((prev) => ({
          ...prev,
          [action.action_id]: {
            status: "confirmed",
            message: result.message,
          },
        }));

        if (action.action_type !== "NAVIGATE_MODULE") {
          await onWorkspaceMutated();
          await onReloadBrief();
        }
        if (result.target_page && action.action_type === "NAVIGATE_MODULE") {
          onNavigatePage(result.target_page);
        }
      } catch (error) {
        setActionStates((prev) => ({
          ...prev,
          [action.action_id]: {
            status: "error",
            message:
              error instanceof Error
                ? error.message
                : "Could not apply the proposed action.",
          },
        }));
      }
    },
    [onNavigatePage, onReloadBrief, onWorkspaceMutated],
  );

  const handleDismissAction = useCallback((actionId: string) => {
    setActionStates((prev) => ({
      ...prev,
      [actionId]: {
        status: "dismissed",
        message: "Cancelled before execution.",
      },
    }));
  }, []);

  if (!open) return null;

  const firstName = userName.trim().split(/\s+/)[0] || "there";

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#2B1D2B]/40 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="SalesGenie Coactive AI Agent"
        className={`flex h-full w-full flex-col border-l border-[#E9DCD5] bg-[#F8F4E9] text-[#2B1D2B] shadow-[0_24px_60px_-16px_rgba(43,29,43,0.45)] transition-all duration-200 ${
          expanded ? "sm:max-w-2xl" : "sm:max-w-lg"
        }`}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E9DCD5] bg-[#502D55] px-4 py-3.5 text-white sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#935073] text-[#F6DBC0] shadow-inner">
              <Sparkles size={19} />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold tracking-tight sm:text-base">
                SalesGenie Coactive AI
              </h2>
              <p className="truncate text-xs text-[#F6DBC0]/90">
                Context-aware sales copilot • Confirmation-gated actions
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              aria-label={expanded ? "Shrink assistant width" : "Expand assistant width"}
              onClick={() => setExpanded((prev) => !prev)}
              className="hidden h-9 w-9 items-center justify-center rounded-xl text-[#F6DBC0] transition hover:bg-white/10 hover:text-white sm:inline-flex"
            >
              {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
            <button
              type="button"
              aria-label="Close Coactive AI Agent"
              onClick={onClose}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-[#F6DBC0] transition hover:bg-white/10 hover:text-white"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3.5 py-3.5 sm:px-5 sm:py-4">
          <div className="space-y-4">
            {/* Welcome Card */}
            <section className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-4 shadow-[0_6px_20px_-14px_rgba(80,45,85,0.22)]">
              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EADBE7] text-[#502D55]">
                  <Bot size={17} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[#2B1D2B]">
                    Hi {firstName}, I’m grounded strictly in your private SalesGenie workspace.
                  </p>
                  <p className="mt-1 text-xs leading-5 text-[#765F76]">
                    Ask about your leads, pipeline, follow-ups, overdue tasks, or uploaded
                    sales datasets. Any database update will wait for your explicit confirmation.
                  </p>
                </div>
              </div>
            </section>

            {/* Proactive Sales Intelligence Panel */}
            <section className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] shadow-[0_6px_20px_-14px_rgba(80,45,85,0.18)]">
              <div className="flex items-center justify-between gap-2 border-b border-[#E9DCD5]/75 px-4 py-3">
                <button
                  type="button"
                  onClick={() => setShowProactive((prev) => !prev)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <Database size={15} className="shrink-0 text-[#935073]" />
                  <span className="truncate text-xs font-bold uppercase tracking-wider text-[#502D55]">
                    Proactive Sales Intelligence
                  </span>
                  {brief && brief.insights.length > 0 && (
                    <span className="rounded-full bg-[#EADBE7] px-2 py-0.5 text-[11px] font-semibold text-[#502D55]">
                      {brief.insights.length}
                    </span>
                  )}
                  <span className="ml-auto text-[#765F76]">
                    {showProactive ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="Refresh proactive insights"
                  onClick={() => void onReloadBrief()}
                  disabled={briefLoading}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#765F76] transition hover:bg-[#F0E5ED] hover:text-[#502D55] disabled:opacity-50"
                >
                  <RefreshCw
                    size={13}
                    className={briefLoading ? "animate-spin" : ""}
                  />
                </button>
              </div>

              {showProactive && (
                <div className="space-y-3 p-4">
                  {briefLoading ? (
                    <p className="flex items-center gap-2 py-2 text-xs text-[#765F76]">
                      <LoaderCircle size={14} className="animate-spin text-[#935073]" />
                      Scanning your CRM records and sales datasets…
                    </p>
                  ) : briefError ? (
                    <p
                      role="alert"
                      className="rounded-xl border border-[#935073]/30 bg-[#EADBE7]/60 px-3 py-2 text-xs text-[#502D55]"
                    >
                      {briefError}
                    </p>
                  ) : brief ? (
                    <>
                      <p className="text-xs font-medium text-[#2B1D2B]">
                        {brief.summary_headline}
                      </p>

                      {brief.insights.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-[#E9DCD5] bg-[#F8F4E9]/60 px-3 py-2.5 text-xs text-[#765F76]">
                          No urgent alerts right now. Add leads, analyze calls, or upload a
                          sales dataset to surface proactive intelligence.
                        </p>
                      ) : (
                        <ul className="space-y-2">
                          {brief.insights.map((insight) => (
                            <li
                              key={insight.id}
                              className="rounded-xl border border-[#E9DCD5]/85 bg-[#F8F4E9]/55 p-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="flex items-center gap-2 text-xs font-semibold text-[#2B1D2B]">
                                  <span
                                    className={`h-2 w-2 shrink-0 rounded-full ${SEVERITY_DOT_STYLES[insight.severity]}`}
                                  />
                                  {insight.title}
                                </span>
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${SOURCE_BADGE_STYLES[insight.source_label]}`}
                                >
                                  {insight.source_label}
                                </span>
                              </div>
                              <p className="mt-1 text-xs leading-4.5 text-[#765F76]">
                                {insight.detail}
                              </p>
                              {insight.target_page && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onNavigatePage(insight.target_page!);
                                  }}
                                  className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#935073] hover:text-[#502D55]"
                                >
                                  Open module <ArrowRight size={11} />
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}

                      {brief.proposed_actions.length > 0 && (
                        <div className="space-y-2 pt-1">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-[#765F76]">
                            Suggested Next Actions (Confirmation Required)
                          </p>
                          {brief.proposed_actions.map((action) => (
                            <ActionConfirmationCard
                              key={action.action_id}
                              action={action}
                              state={actionStates[action.action_id]}
                              onConfirm={() => void handleConfirmAction(action)}
                              onDismiss={() => handleDismissAction(action.action_id)}
                            />
                          ))}
                        </div>
                      )}
                    </>
                  ) : null}
                </div>
              )}
            </section>

            {/* Suggested Questions */}
            {brief && brief.suggested_questions.length > 0 && (
              <section aria-label="Suggested questions">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#765F76]">
                  Suggested Questions
                </p>
                <div className="flex flex-wrap gap-2">
                  {brief.suggested_questions.map((item) => (
                    <button
                      key={item.question}
                      type="button"
                      disabled={sending}
                      onClick={() => void handleSend(item.question)}
                      className="rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-1.5 text-left text-xs font-medium text-[#502D55] transition hover:border-[#935073] hover:bg-[#F0E5ED] disabled:opacity-50"
                    >
                      {item.question}
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Chat History */}
            {messages.length > 0 && (
              <section aria-label="Conversation history" className="space-y-3 pt-1">
                {messages.map((msg) =>
                  msg.role === "user" ? (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#502D55] px-4 py-2.5 text-sm text-white shadow-sm">
                        {msg.content}
                      </div>
                    </div>
                  ) : (
                    <article
                      key={msg.id}
                      className="space-y-3 rounded-2xl rounded-bl-sm border border-[#E9DCD5] bg-[#FFFCF7] p-4 shadow-sm"
                    >
                      <p className="whitespace-pre-line text-sm leading-relaxed text-[#2B1D2B]">
                        {msg.content}
                      </p>

                      {msg.factualHighlights && msg.factualHighlights.length > 0 && (
                        <div className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9]/70 p-3">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-[#502D55]">
                            Observed Workspace Data
                          </p>
                          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#2B1D2B]">
                            {msg.factualHighlights.map((fact, idx) => (
                              <li key={idx}>{fact}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {msg.recommendedNextSteps &&
                        msg.recommendedNextSteps.length > 0 && (
                          <div className="rounded-xl border border-[#935073]/25 bg-[#EADBE7]/35 p-3">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-[#935073]">
                              AI Recommendations
                            </p>
                            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#2B1D2B]">
                              {msg.recommendedNextSteps.map((step, idx) => (
                                <li key={idx}>{step}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                      {msg.proposedActions && msg.proposedActions.length > 0 && (
                        <div className="space-y-2">
                          {msg.proposedActions.map((action) => (
                            <ActionConfirmationCard
                              key={action.action_id}
                              action={action}
                              state={actionStates[action.action_id]}
                              onConfirm={() => void handleConfirmAction(action)}
                              onDismiss={() => handleDismissAction(action.action_id)}
                            />
                          ))}
                        </div>
                      )}

                      {msg.suggestedQuestions && msg.suggestedQuestions.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {msg.suggestedQuestions.map((followUp) => (
                            <button
                              key={followUp}
                              type="button"
                              disabled={sending}
                              onClick={() => void handleSend(followUp)}
                              className="rounded-full border border-[#E9DCD5] bg-[#F8F4E9] px-2.5 py-1 text-[11px] font-medium text-[#502D55] transition hover:border-[#935073] hover:bg-[#F0E5ED] disabled:opacity-50"
                            >
                              {followUp}
                            </button>
                          ))}
                        </div>
                      )}

                      {msg.notice && (
                        <p className="text-[11px] text-[#765F76]">{msg.notice}</p>
                      )}
                    </article>
                  ),
                )}
              </section>
            )}

            {sending && (
              <div className="flex items-center gap-2 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] px-4 py-3 text-xs text-[#765F76]">
                <LoaderCircle size={15} className="animate-spin text-[#935073]" />
                Analyzing your workspace records…
              </div>
            )}

            {chatError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-2xl border border-[#935073]/35 bg-[#EADBE7]/65 px-4 py-3 text-xs text-[#502D55]"
              >
                <AlertTriangle size={15} className="mt-0.5 shrink-0 text-[#935073]" />
                <span>{chatError}</span>
              </div>
            )}

            <div ref={endOfChatRef} />
          </div>
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void handleSend();
          }}
          className="shrink-0 border-t border-[#E9DCD5] bg-[#FFFCF7] p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:p-4"
        >
          <div className="flex items-end gap-2 rounded-2xl border border-[#E9DCD5] bg-[#F8F4E9]/70 p-1.5 focus-within:border-[#935073] sm:p-2">
            <textarea
              rows={2}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Ask about leads, pipeline, top companies, overdue tasks, or sales revenue..."
              aria-label="Ask SalesGenie Coactive AI"
              className="max-h-28 min-h-[2.75rem] min-w-0 flex-1 resize-none bg-transparent px-2 py-1 text-sm text-[#2B1D2B] outline-none placeholder:text-[#765F76]"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message to Coactive AI"
              className="inline-flex h-10 min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#935073] px-3 text-xs font-semibold text-white transition hover:bg-[#502D55] disabled:cursor-not-allowed disabled:opacity-50 sm:px-3.5"
            >
              <Send size={14} />
              <span>Ask</span>
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}

function ActionConfirmationCard({
  action,
  state,
  onConfirm,
  onDismiss,
}: {
  action: AgentProposedAction;
  state?: ActionExecutionState;
  onConfirm: () => void;
  onDismiss: () => void;
}) {
  const status = state?.status ?? "idle";

  return (
    <div className="rounded-xl border border-[#935073]/30 bg-[#F8F4E9] p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EADBE7] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#502D55]">
              <ShieldCheck size={11} />
              {ACTION_TYPE_LABELS[action.action_type]}
            </span>
            {action.new_status && (
              <span className="rounded-full bg-[#F6DBC0] px-2 py-0.5 text-[10px] font-semibold text-[#2B1D2B]">
                → {action.new_status}
              </span>
            )}
            {action.followup_channel && (
              <span className="rounded-full bg-[#F6DBC0] px-2 py-0.5 text-[10px] font-semibold text-[#2B1D2B]">
                {action.followup_channel}
              </span>
            )}
            {action.followup_scheduled_at && (
              <span className="rounded-full bg-[#FFFCF7] px-2 py-0.5 text-[10px] font-medium text-[#502D55] border border-[#E9DCD5]">
                {new Date(action.followup_scheduled_at).toLocaleString()}
              </span>
            )}
          </div>
          <p className="mt-1.5 text-xs font-bold text-[#2B1D2B]">{action.title}</p>
          <p className="mt-0.5 text-xs leading-4.5 text-[#765F76]">
            {action.description}
          </p>
        </div>
      </div>

      {status === "confirmed" ? (
        <p className="mt-2.5 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 size={14} className="shrink-0" />
          {state?.message || "Action confirmed and applied."}
        </p>
      ) : status === "dismissed" ? (
        <p className="mt-2.5 text-[11px] font-medium text-[#765F76]">
          {state?.message || "Cancelled."}
        </p>
      ) : (
        <>
          {status === "error" && state?.message && (
            <p
              role="alert"
              className="mt-2 rounded-lg border border-[#935073]/35 bg-[#EADBE7]/60 px-2.5 py-1.5 text-[11px] text-[#502D55]"
            >
              {state.message}
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={status === "submitting"}
              onClick={onConfirm}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#935073] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#502D55] disabled:opacity-50"
            >
              {status === "submitting" && (
                <LoaderCircle size={12} className="animate-spin" />
              )}
              {action.action_type === "NAVIGATE_MODULE"
                ? "Confirm & Open"
                : "Confirm & Apply"}
            </button>
            <button
              type="button"
              disabled={status === "submitting"}
              onClick={onDismiss}
              className="min-h-9 rounded-lg border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-1.5 text-xs font-medium text-[#765F76] transition hover:bg-[#F0E5ED] hover:text-[#2B1D2B] disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}
