import {
  ArrowUpRight,
  Bell,
  BrainCircuit,
  Building2,
  ChevronDown,
  LayoutDashboard,
  LoaderCircle,
  Mail,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Target,
  Users,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { Lead, LeadInput } from "./services/leadService";
import {
  createLead,
  deleteLead,
  getLead,
  getLeads,
  updateLead,
} from "./services/leadService";
import {
  getAISummary,
  type AISummary,
} from "./services/aiService";
import LeadIntelligencePage from "./components/LeadIntelligencePage";
import LeadManagementPage from "./components/LeadManagementPage";
import LeadScoringPage from "./components/LeadScoringPage";
import OutreachPage from "./components/OutreachPage";

type PageId = "dashboard" | "leads" | "intelligence" | "outreach" | "scoring";

const navigation: {
  id: PageId;
  name: string;
  icon: typeof LayoutDashboard;
}[] = [
  { id: "dashboard", name: "Dashboard", icon: LayoutDashboard },
  { id: "leads", name: "Lead Management", icon: Users },
  { id: "intelligence", name: "Lead Intelligence", icon: BrainCircuit },
  { id: "outreach", name: "AI Outreach", icon: Mail },
  { id: "scoring", name: "Lead Scoring", icon: Target },
];

const pageDescriptions: Record<PageId, { title: string; description: string }> = {
  dashboard: {
    title: "Dashboard",
    description: "Your sales intelligence overview",
  },
  leads: {
    title: "Lead Management",
    description: "Create, review, import, search, and qualify your leads",
  },
  intelligence: {
    title: "Lead Intelligence",
    description: "Analyze supplied company profiles and lead information",
  },
  outreach: {
    title: "AI Outreach",
    description: "Prepare personalized, reviewable outreach drafts",
  },
  scoring: {
    title: "Lead Scoring",
    description: "Prioritize leads using transparent qualification factors",
  },
};

const statusStyles: Record<string, string> = {
  NEW: "bg-blue-50 text-blue-700",
  CONTACTED: "bg-amber-50 text-amber-700",
  QUALIFIED: "bg-emerald-50 text-emerald-700",
  CONVERTED: "bg-violet-50 text-violet-700",
};

function App() {
  const [activePage, setActivePage] = useState<PageId>("dashboard");
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<AISummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [showLeadDetails, setShowLeadDetails] = useState(false);

  useEffect(() => {
    let active = true;

    getLeads()
      .then((data) => {
        if (active) {
          setLeads(data);
          setError("");
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Unable to load leads.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    getAISummary()
      .then((data) => {
        if (active) {
          setSummary(data);
          setSummaryError("");
        }
      })
      .catch((summaryLoadError: unknown) => {
        if (active) {
          setSummaryError(
            summaryLoadError instanceof Error
              ? summaryLoadError.message
              : "Unable to load dashboard metrics.",
          );
        }
      })
      .finally(() => {
        if (active) setSummaryLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function reloadSummary() {
    setSummaryLoading(true);
    setSummaryError("");
    try {
      setSummary(await getAISummary());
    } catch (summaryLoadError) {
      setSummaryError(
        summaryLoadError instanceof Error
          ? summaryLoadError.message
          : "Unable to load dashboard metrics.",
      );
    } finally {
      setSummaryLoading(false);
    }
  }

  function refreshDashboard() {
    setLoading(true);
    setError("");
    getLeads()
      .then(setLeads)
      .catch((loadError: unknown) => {
        setError(
          loadError instanceof Error ? loadError.message : "Unable to load leads.",
        );
      })
      .finally(() => setLoading(false));
    void reloadSummary();
  }

  async function saveLead(data: LeadInput, id?: string) {
    if (id) {
      const updatedLead = await updateLead(id, data);
      setLeads((current) =>
        current.map((lead) => (lead.id === updatedLead.id ? updatedLead : lead)),
      );
    } else {
      const newLead = await createLead(data);
      setLeads((current) => [newLead, ...current]);
    }
    void reloadSummary();
  }

  async function removeLead(lead: Lead) {
    await deleteLead(lead.id);
    setLeads((current) => current.filter((item) => item.id !== lead.id));
    if (selectedLead?.id === lead.id) {
      setSelectedLead(null);
      setShowLeadDetails(false);
    }
    void reloadSummary();
  }

  async function viewLead(lead: Lead) {
    setShowLeadDetails(true);
    setSelectedLead(null);
    setDetailLoading(true);
    setDetailError("");
    try {
      setSelectedLead(await getLead(lead.id));
    } catch (loadError) {
      setDetailError(
        loadError instanceof Error ? loadError.message : "Unable to load lead details.",
      );
    } finally {
      setDetailLoading(false);
    }
  }

  const page = pageDescriptions[activePage];
  const insightCount =
    (summary?.company_analyses ?? 0) + (summary?.lead_insights ?? 0);
  const metrics = [
    {
      title: "Total Leads",
      icon: Users,
      value: summaryLoading ? "—" : summary?.total_leads ?? leads.length,
      description: summary ? "Live database records" : "Metrics unavailable",
    },
    {
      title: "Qualified Leads",
      icon: Target,
      value: summaryLoading ? "—" : summary?.qualified_leads ?? "—",
      description: summary ? "Current pipeline status" : "Metrics unavailable",
    },
    {
      title: "Saved AI Insights",
      icon: BrainCircuit,
      value: summaryLoading ? "—" : summary ? insightCount : "—",
      description: summary ? "Stored company and lead insights" : "Metrics unavailable",
    },
    {
      title: "Email Drafts",
      icon: Mail,
      value: summaryLoading ? "—" : summary?.email_drafts ?? "—",
      description: summary ? "Saved PostgreSQL drafts" : "Metrics unavailable",
    },
  ];

  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="sticky top-0 flex h-screen w-16 shrink-0 self-start flex-col bg-slate-950 text-white sm:w-64">
        <div className="border-b border-slate-800 px-3 py-5 sm:px-6">
          <h1 className="text-center text-lg font-bold tracking-tight sm:text-left sm:text-2xl">
            <span className="sm:hidden">
              S<span className="text-blue-400">G</span>
            </span>
            <span className="hidden sm:inline">
              SalesGenie<span className="text-blue-400"> AI</span>
            </span>
          </h1>
          <p className="mt-2 hidden text-xs tracking-widest text-slate-400 sm:block">
            SALES INTELLIGENCE
          </p>
        </div>

        <div className="flex-1 px-2 py-6 sm:px-4">
          <p className="mb-4 hidden px-3 text-xs uppercase tracking-wider text-slate-500 sm:block">
            Workspace
          </p>
          <nav aria-label="Workspace" className="space-y-2">
            {navigation.map((item) => {
              const Icon = item.icon;
              const active = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-label={item.name}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setActivePage(item.id)}
                  className={`flex w-full items-center justify-center gap-3 rounded-lg px-3 py-3 text-sm transition sm:justify-start ${
                    active
                      ? "bg-blue-600 text-white"
                      : "text-slate-400 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  <Icon size={19} />
                  <span className="hidden sm:inline">{item.name}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-slate-800 p-2 sm:p-4">
          <button
            type="button"
            aria-label="Settings"
            className="flex w-full items-center justify-center gap-3 p-3 text-sm text-slate-400 sm:justify-start"
          >
            <Settings size={19} />
            <span className="hidden sm:inline">Settings</span>
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1">
        <header className="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
          <div>
            <h2 className="text-xl font-semibold text-slate-800">{page.title}</h2>
            <p className="text-sm text-slate-500">{page.description}</p>
          </div>
          <div className="flex items-center gap-3 sm:gap-5">
            <button
              type="button"
              aria-label="Refresh dashboard data"
              onClick={refreshDashboard}
              disabled={loading || summaryLoading}
              className="text-slate-500 transition hover:text-blue-600 disabled:opacity-50"
            >
              <RefreshCw
                size={19}
                className={loading || summaryLoading ? "animate-spin" : ""}
              />
            </button>
            <button
              type="button"
              aria-label="Notifications"
              className="text-slate-500 hover:text-slate-800"
            >
              <Bell size={20} />
            </button>
            <div className="flex items-center gap-2 border-l border-slate-200 pl-3 sm:pl-5">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-100 font-semibold text-blue-700">
                S
              </div>
              <span className="hidden text-sm font-medium text-slate-700 sm:inline">
                Workspace
              </span>
              <ChevronDown size={16} className="hidden text-slate-400 sm:block" />
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-7xl p-4 lg:p-5">
          {activePage === "dashboard" && (
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-2xl font-bold text-slate-800">
                  Welcome to SalesGenie AI
                </h3>
                <p className="mt-1 text-slate-500">
                  Manage your leads and accelerate your sales workflow.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActivePage("leads")}
                className="flex items-center justify-center gap-2 self-start rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700"
              >
                <Plus size={18} />
                Manage Leads
              </button>
            </div>
          )}

          {(error || summaryError) && activePage === "dashboard" && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {error || summaryError}
            </div>
          )}

          {activePage === "dashboard" && (
            <>
              <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {metrics.map((metric) => {
                  const Icon = metric.icon;
                  return (
                    <div
                      key={metric.title}
                      className="rounded-xl border border-slate-200 bg-white p-4"
                    >
                      <div className="flex items-center justify-between">
                        <p className="text-sm text-slate-500">{metric.title}</p>
                        <div className="rounded-lg bg-blue-50 p-2 text-blue-600">
                          <Icon size={19} />
                        </div>
                      </div>
                      <p className="mt-3 text-3xl font-bold text-slate-800">
                        {metric.value}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        {metric.description}
                      </p>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                <section className="rounded-xl border border-slate-200 bg-white p-4 xl:col-span-2">
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <h3 className="font-semibold text-slate-800">Recent leads</h3>
                      <p className="mt-1 text-sm text-slate-500">
                        Latest prospect records from the database
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActivePage("leads")}
                      className="flex items-center gap-1 text-sm text-blue-600 hover:text-blue-700"
                    >
                      View all <ArrowUpRight size={16} />
                    </button>
                  </div>

                  {loading ? (
                    <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
                      <LoaderCircle size={18} className="animate-spin" />
                      Loading leads...
                    </div>
                  ) : leads.length === 0 ? (
                    <div className="py-8 text-center">
                      <Users size={30} className="mx-auto text-slate-300" />
                      <p className="mt-2 font-medium text-slate-700">No leads yet</p>
                      <button
                        type="button"
                        onClick={() => setActivePage("leads")}
                        className="mt-2 text-sm font-medium text-blue-600"
                      >
                        Add your first lead
                      </button>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[560px] text-left text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th scope="col" className="py-2 pr-3 font-medium">Lead</th>
                            <th scope="col" className="py-2 pr-3 font-medium">Company</th>
                            <th scope="col" className="py-2 pr-3 font-medium">Job title</th>
                            <th scope="col" className="py-2 font-medium">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {leads.slice(0, 5).map((lead) => (
                            <tr key={lead.id} className="border-b border-slate-100 last:border-0">
                              <td className="py-2 pr-3">
                                <button
                                  type="button"
                                  onClick={() => void viewLead(lead)}
                                  className="text-left font-medium text-slate-800 hover:text-blue-600"
                                >
                                  {lead.first_name} {lead.last_name}
                                </button>
                                <p className="text-xs text-slate-500">{lead.email}</p>
                              </td>
                              <td className="py-2 pr-3 text-slate-600">{lead.company_name}</td>
                              <td className="py-2 pr-3 text-slate-600">{lead.job_title || "—"}</td>
                              <td className="py-2">
                                <span
                                  className={`rounded-full px-3 py-1 text-xs ${
                                    statusStyles[lead.status.toUpperCase()] ??
                                    "bg-slate-100 text-slate-600"
                                  }`}
                                >
                                  {lead.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="mb-2 flex items-center gap-2">
                    <Sparkles size={19} className="text-blue-600" />
                    <h3 className="font-semibold text-slate-800">AI workspace</h3>
                  </div>
                  <p className="text-sm text-slate-500">
                    Generate grounded insights and outreach for your saved leads.
                  </p>
                  <div className="mt-4 space-y-2">
                    <button
                      type="button"
                      onClick={() => setActivePage("intelligence")}
                      className="flex w-full items-center gap-3 rounded-lg border border-slate-200 p-3 text-left hover:border-blue-200 hover:bg-blue-50"
                    >
                      <Building2 size={18} className="text-blue-600" />
                      <span className="text-sm font-medium text-slate-700">
                        Company and lead intelligence
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActivePage("outreach")}
                      className="flex w-full items-center gap-3 rounded-lg border border-slate-200 p-3 text-left hover:border-teal-200 hover:bg-teal-50"
                    >
                      <Mail size={18} className="text-teal-700" />
                      <span className="text-sm font-medium text-slate-700">
                        Email and outreach
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActivePage("scoring")}
                      className="flex w-full items-center gap-3 rounded-lg border border-slate-200 p-3 text-left hover:border-blue-200 hover:bg-blue-50"
                    >
                      <Target size={18} className="text-blue-600" />
                      <span className="text-sm font-medium text-slate-700">
                        Transparent lead scoring
                      </span>
                    </button>
                  </div>
                </section>
              </div>
            </>
          )}

          {activePage === "leads" && (
            <LeadManagementPage
              leads={leads}
              loading={loading}
              error={error}
              onRefresh={refreshDashboard}
              onImportComplete={refreshDashboard}
              onSave={saveLead}
              onDelete={removeLead}
              onView={(lead) => void viewLead(lead)}
            />
          )}
          {activePage === "intelligence" && <LeadIntelligencePage leads={leads} />}
          {activePage === "outreach" && <OutreachPage leads={leads} />}
          {activePage === "scoring" && <LeadScoringPage leads={leads} />}
        </div>
      </main>

      {showLeadDetails && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setShowLeadDetails(false);
              setSelectedLead(null);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="lead-details-title"
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 id="lead-details-title" className="text-lg font-semibold text-slate-800">
                Lead details
              </h2>
              <button
                type="button"
                aria-label="Close lead details"
                onClick={() => {
                  setShowLeadDetails(false);
                  setSelectedLead(null);
                }}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>
            {detailLoading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
                <LoaderCircle size={18} className="animate-spin" />
                Loading lead details...
              </div>
            ) : detailError ? (
              <p role="alert" className="py-6 text-sm text-red-600">
                {detailError}
              </p>
            ) : selectedLead ? (
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DetailField
                  label="Name"
                  value={`${selectedLead.first_name} ${selectedLead.last_name}`}
                />
                <DetailField label="Email" value={selectedLead.email} />
                <DetailField label="Company" value={selectedLead.company_name} />
                <DetailField label="Job title" value={selectedLead.job_title || "—"} />
                <DetailField label="Status" value={selectedLead.status} />
                <DetailField
                  label="Created"
                  value={new Date(selectedLead.created_at).toLocaleString()}
                />
                <div className="sm:col-span-2">
                  <DetailField label="Notes" value={selectedLead.notes || "No notes"} />
                </div>
              </dl>
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </dt>
      <dd className="mt-1 break-words text-sm text-slate-800">{value}</dd>
    </div>
  );
}

export default App;
