import {
  Bell,
  BrainCircuit,
  CalendarClock,
  CheckCheck,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  Moon,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  Target,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import AuroraBackground from "./components/AuroraBackground";
import DashboardPage from "./components/DashboardPage";
import CompanySelector from "./components/CompanySelector";
import { DEFAULT_COMPANY_SORT } from "./components/companySelectorOptions";
import type { CompanySort } from "./components/companySelectorOptions";
import { DEFAULT_LEAD_SORT } from "./components/leadSortOptions";
import type { LeadSort } from "./components/leadSortOptions";
import ConversationsPage from "./components/ConversationsPage";
import AuthPages from "./components/AuthPages";
import type { AuthMode } from "./components/AuthPages";
import CoactiveAgentDrawer from "./components/CoactiveAgentDrawer";
import FollowUpsPage from "./components/FollowUpsPage";
import LeadIntelligencePage from "./components/LeadIntelligencePage";
import LandingPage from "./components/LandingPage";
import LeadManagementPage from "./components/LeadManagementPage";
import LeadScoringPage from "./components/LeadScoringPage";
import OutreachPage from "./components/OutreachPage";
import SalesPredictionPage from "./components/SalesPredictionPage";
import {
  clearStoredAuthToken,
  getCurrentUser,
  getStoredAccessToken,
  logoutAccount,
  setOnUnauthorizedHandler,
  type AuthUser,
} from "./services/authService";
import {
  createLead,
  deleteLead,
  getLead,
  getLeads,
  updateLead,
} from "./services/leadService";
import type { Lead, LeadInput } from "./services/leadService";
import {
  getCompanies,
  getDashboardData,
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "./services/platformService";
import type {
  Company,
  DashboardData,
  Notification,
} from "./services/platformService";
import {
  getProactiveBrief,
  type AgentProactiveBrief,
} from "./services/agentService";
import {
  getLeadFollowUps,
  type FollowUpItem,
} from "./services/followUpService";

type PageId =
  | "dashboard"
  | "leads"
  | "followups"
  | "intelligence"
  | "conversations"
  | "outreach"
  | "scoring"
  | "prediction";
type Theme = "light" | "dark";

const navigation: {
  id: PageId;
  name: string;
  icon: typeof LayoutDashboard;
}[] = [
  { id: "dashboard", name: "Dashboard", icon: LayoutDashboard },
  { id: "leads", name: "Lead Management", icon: Users },
  { id: "followups", name: "Follow-ups", icon: CalendarClock },
  { id: "intelligence", name: "Lead Intelligence", icon: BrainCircuit },
  { id: "conversations", name: "Conversations", icon: MessageSquare },
  { id: "outreach", name: "AI Outreach", icon: Mail },
  { id: "scoring", name: "Lead Scoring", icon: Target },
  { id: "prediction", name: "Sales Prediction", icon: TrendingUp },
];

function NotificationPanel({
  notifications,
  unreadCount,
  loading,
  error,
  onRead,
  onReadAll,
}: {
  notifications: Notification[];
  unreadCount: number;
  loading: boolean;
  error: string;
  onRead: (notification: Notification) => void;
  onReadAll: () => void;
}) {
  return (
    <section
      aria-label="Notifications"
      className="fixed right-3 top-[7.5rem] z-40 flex max-h-[min(34rem,calc(100vh-8.5rem))] w-[min(25rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] shadow-[0_18px_40px_-14px_rgba(80,45,85,0.28)] sm:right-6 lg:top-[4.25rem] lg:max-h-[min(34rem,calc(100vh-5rem))]"
    >
      <header className="flex items-center justify-between border-b border-[#E9DCD5] bg-[#FFFCF7] px-4 py-3">
        <div>
          <h3 className="font-semibold text-[#2B1D2B]">Notifications</h3>
          <p className="text-xs text-[#765F76]">{unreadCount} unread</p>
        </div>
        <button
          type="button"
          onClick={onReadAll}
          disabled={!unreadCount}
          className="flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-[#935073] transition hover:bg-[#F0E5ED] hover:text-[#502D55] disabled:cursor-default disabled:text-[#765F76]/60 disabled:hover:bg-transparent"
        >
          <CheckCheck size={15} />
          Mark all read
        </button>
      </header>
      <div className="min-h-24 flex-1 overflow-y-auto">
        {error ? (
          <p
            role="alert"
            className="m-3 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/55 p-3 text-sm text-[#502D55]"
          >
            {error}
          </p>
        ) : loading ? (
          <p className="flex items-center justify-center gap-2 p-8 text-sm text-[#765F76]">
            <LoaderCircle size={16} className="animate-spin text-[#935073]" /> Loading notifications…
          </p>
        ) : notifications.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EADBE7]/75 text-[#502D55]">
              <Bell size={20} />
            </div>
            <p className="mt-3 text-sm font-medium text-[#2B1D2B]">You’re all caught up</p>
            <p className="mt-1 text-xs text-[#765F76]">Notifications will appear when real workspace events occur.</p>
          </div>
        ) : (
          notifications.map((notification) => (
            <button
              key={notification.id}
              type="button"
              onClick={() => onRead(notification)}
              className={`w-full border-b border-[#E9DCD5]/75 px-4 py-3 text-left transition hover:bg-[#F0E5ED]/75 ${notification.is_read ? "" : "bg-[#EADBE7]/45"}`}
            >
              <span className="flex items-start gap-2.5">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${notification.is_read ? "bg-transparent" : "bg-[#935073]"}`} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-[#2B1D2B]">{notification.title}</span>
                  <span className="mt-0.5 block text-xs leading-5 text-[#765F76]">{notification.message}</span>
                  <time className="mt-1 block text-[11px] text-[#765F76]/85" dateTime={notification.created_at}>
                    {new Date(notification.created_at).toLocaleString()}
                  </time>
                </span>
              </span>
            </button>
          ))
        )}
      </div>
    </section>
  );
}

type AppView =
  | "landing"
  | "signin"
  | "register"
  | "forgot-password"
  | "reset-password"
  | "workspace";

function viewFromHash(): AppView {
  const hash = window.location.hash;
  const pathname = window.location.pathname;
  if (hash === "#signin") return "signin";
  if (hash === "#register") return "register";
  if (hash === "#forgot-password" || pathname === "/forgot-password") {
    return "forgot-password";
  }
  if (hash.startsWith("#reset-password") || pathname === "/reset-password") {
    return "reset-password";
  }
  if (hash === "#workspace") return "workspace";
  return "landing";
}

function resetTokenFromLocation(): string {
  const hash = window.location.hash;
  const queryStart = hash.indexOf("?");
  if (queryStart !== -1) {
    const hashParams = new URLSearchParams(hash.slice(queryStart + 1));
    const hashToken = hashParams.get("token")?.trim();
    if (hashToken) return hashToken;
  }
  const searchParams = new URLSearchParams(window.location.search);
  return searchParams.get("token")?.trim() || "";
}

function userInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "SG";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function AppShell() {
  const [appView, setAppView] = useState<AppView>(() => viewFromHash());
  const [resetToken, setResetToken] = useState<string>(() =>
    resetTokenFromLocation(),
  );
  const [sessionUser, setSessionUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(() => {
    const initialView = viewFromHash();
    if (initialView === "forgot-password" || initialView === "reset-password") {
      return false;
    }
    return Boolean(getStoredAccessToken());
  });
  const [authNotice, setAuthNotice] = useState("");
  const [activePage, setActivePage] = useState<PageId>("dashboard");
  const [leads, setLeads] = useState<Lead[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [selectedCompanyId, setSelectedCompanyId] = useState("");
  const [companySort, setCompanySort] =
    useState<CompanySort>(DEFAULT_COMPANY_SORT);
  const [leadSort, setLeadSort] =
    useState<LeadSort>(DEFAULT_LEAD_SORT);
  const [leadStatusFilter, setLeadStatusFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [error, setError] = useState("");
  const [dashboardError, setDashboardError] = useState("");
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationLoading, setNotificationLoading] = useState(true);
  const [notificationError, setNotificationError] = useState("");
  const [notificationPanelOpen, setNotificationPanelOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(() =>
    localStorage.getItem("salesgenie-theme") === "dark" ? "dark" : "light",
  );
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [leadFollowUps, setLeadFollowUps] = useState<FollowUpItem[]>([]);
  const [leadFollowUpsLoading, setLeadFollowUpsLoading] = useState(false);
  const [dashboardSearch, setDashboardSearch] = useState("");
  const [dashboardStartDate, setDashboardStartDate] = useState("");
  const [dashboardEndDate, setDashboardEndDate] = useState("");
  const [leadSearch, setLeadSearch] = useState("");
  const [followupSearch, setFollowupSearch] = useState("");
  const [scheduleLeadId, setScheduleLeadId] = useState("");
  const [intelligenceSearch, setIntelligenceSearch] = useState("");
  const [conversationSearch, setConversationSearch] = useState("");
  const [outreachSearch, setOutreachSearch] = useState("");
  const [scoringSearch, setScoringSearch] = useState("");
  const [predictionSearch, setPredictionSearch] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [agentDrawerOpen, setAgentDrawerOpen] = useState(false);
  const [agentBrief, setAgentBrief] = useState<AgentProactiveBrief | null>(null);
  const [agentBriefLoading, setAgentBriefLoading] = useState(true);
  const [agentBriefError, setAgentBriefError] = useState("");

  const loadCoreData = useCallback(async () => {
    try {
      const [leadRows, companyRows] = await Promise.all([getLeads(), getCompanies()]);
      setError("");
      setLeads(leadRows);
      setCompanies(companyRows);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load workspace records.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDashboard = useCallback(async () => {
    try {
      setDashboard(
        await getDashboardData(
          selectedCompanyId || undefined,
          dashboardStartDate || undefined,
          dashboardEndDate || undefined,
        ),
      );
      setDashboardError("");
    } catch (loadError) {
      setDashboardError(loadError instanceof Error ? loadError.message : "Unable to load dashboard analytics.");
      setDashboard(null);
    } finally {
      setDashboardLoading(false);
    }
  }, [selectedCompanyId, dashboardStartDate, dashboardEndDate]);

  function changeDashboardDateRange(startDate: string, endDate: string) {
    setDashboardLoading(true);
    setDashboardStartDate(startDate);
    setDashboardEndDate(endDate);
  }

  const loadNotifications = useCallback(async () => {
    try {
      const result = await getNotifications();
      setNotificationError("");
      setNotifications(result.notifications);
      setUnreadCount(result.unread_count);
    } catch (loadError) {
      setNotificationError(loadError instanceof Error ? loadError.message : "Unable to load notifications.");
    } finally {
      setNotificationLoading(false);
    }
  }, []);

  const loadAgentBrief = useCallback(async () => {
    setAgentBriefLoading(true);
    try {
      const result = await getProactiveBrief(selectedCompanyId || undefined);
      setAgentBriefError("");
      setAgentBrief(result);
    } catch (loadError) {
      setAgentBriefError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load proactive AI insights.",
      );
    } finally {
      setAgentBriefLoading(false);
    }
  }, [selectedCompanyId]);

  const refreshWorkspace = useCallback(async () => {
    setLoading(true);
    setDashboardLoading(true);
    await Promise.all([
      loadCoreData(),
      loadDashboard(),
      loadNotifications(),
      loadAgentBrief(),
    ]);
  }, [loadCoreData, loadDashboard, loadNotifications, loadAgentBrief]);

  function selectCompany(companyId: string) {
    setDashboardLoading(true);
    setSelectedCompanyId(companyId);
  }

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("salesgenie-theme", theme);
  }, [theme]);

  useEffect(() => {
    if (!sessionUser) return;
    void Promise.resolve().then(() => {
      void loadCoreData();
      void loadNotifications();
    });
  }, [sessionUser, loadCoreData, loadNotifications]);

  useEffect(() => {
    if (!sessionUser) return;
    void Promise.resolve().then(() => {
      void loadDashboard();
      void loadAgentBrief();
    });
  }, [sessionUser, loadDashboard, loadAgentBrief]);

  useEffect(() => {
    if (!sessionUser) return;
    const timer = window.setInterval(() => {
      void loadCoreData();
      void loadDashboard();
      void loadNotifications();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [sessionUser, loadCoreData, loadDashboard, loadNotifications]);

  useEffect(() => {
    const handleHashChange = () => {
      setAppView(viewFromHash());
      setResetToken(resetTokenFromLocation());
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [mobileNavOpen]);

  function resetWorkspaceState() {
    setLeads([]);
    setCompanies([]);
    setDashboard(null);
    setNotifications([]);
    setUnreadCount(0);
    setSelectedCompanyId("");
    setLeadStatusFilter("ALL");
    setSelectedLead(null);
    setDetailOpen(false);
    setLeadFollowUps([]);
    setLeadFollowUpsLoading(false);
    setScheduleLeadId("");
    setNotificationPanelOpen(false);
    setMobileNavOpen(false);
    setError("");
    setDashboardError("");
    setAgentDrawerOpen(false);
    setAgentBrief(null);
    setAgentBriefError("");
    setAgentBriefLoading(false);
  }

  function navigateToView(nextView: AppView) {
    setAppView(nextView);
    const targetHash = nextView === "landing" ? "" : `#${nextView}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = nextView === "landing" ? "" : nextView;
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  useEffect(() => {
    setOnUnauthorizedHandler((message) => {
      setSessionUser(null);
      resetWorkspaceState();
      setAuthNotice(message || "Your session has expired. Please sign in again.");
      setAppView("signin");
      if (window.location.hash !== "#signin") {
        window.location.hash = "signin";
      }
    });
    return () => setOnUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    const initialView = viewFromHash();
    const token = getStoredAccessToken();
    if (!token || initialView === "forgot-password" || initialView === "reset-password") {
      return;
    }
    let active = true;
    void getCurrentUser()
      .then((user) => {
        if (!active) return;
        setSessionUser(user);
        setAuthNotice("");
      })
      .catch(() => {
        if (!active) return;
        clearStoredAuthToken();
        setSessionUser(null);
        if (window.location.hash === "#workspace") {
          setAuthNotice("Your session has expired. Please sign in again.");
          setAppView("signin");
          window.location.hash = "signin";
        }
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function enterWorkspace(
    initialTab: "dashboard" | "prediction" | "conversations" = "dashboard",
  ) {
    if (!sessionUser) {
      navigateToView("signin");
      return;
    }
    setActivePage(initialTab);
    navigateToView("workspace");
  }

  function returnToLanding() {
    setAuthNotice("");
    navigateToView("landing");
  }

  function navigatePage(nextPage: PageId) {
    setActivePage(nextPage);
    setMobileNavOpen(false);
  }

  function handleAuthenticated(user: AuthUser) {
    resetWorkspaceState();
    setAuthNotice("");
    setSessionUser(user);
    setLoading(true);
    setDashboardLoading(true);
    setActivePage("dashboard");
    navigateToView("workspace");
  }

  async function handleLogout() {
    await logoutAccount();
    setSessionUser(null);
    resetWorkspaceState();
    setAuthNotice("");
    navigateToView("landing");
  }

  const visibleLeads = useMemo(() => {
    if (!selectedCompanyId) return leads;
    return leads.filter((lead) => lead.company_id === selectedCompanyId);
  }, [leads, selectedCompanyId]);

  async function saveLead(data: LeadInput, id?: string): Promise<Lead> {
    const saved = id ? await updateLead(id, data) : await createLead(data);
    await refreshWorkspace();
    return saved;
  }

  async function removeLead(lead: Lead) {
    await deleteLead(lead.id);
    if (selectedLead?.id === lead.id) {
      setSelectedLead(null);
      setDetailOpen(false);
    }
    await refreshWorkspace();
  }

  async function viewLead(lead: Lead) {
    setSelectedLead(null);
    setLeadFollowUps([]);
    setDetailOpen(true);
    setDetailLoading(true);
    setLeadFollowUpsLoading(true);
    setDetailError("");
    try {
      const [leadDetail, followUpHistory] = await Promise.all([
        getLead(lead.id),
        getLeadFollowUps(lead.id).catch(() => null),
      ]);
      setSelectedLead(leadDetail);
      if (followUpHistory) {
        setLeadFollowUps(followUpHistory.items);
      }
    } catch (loadError) {
      setDetailError(loadError instanceof Error ? loadError.message : "Unable to load lead details.");
    } finally {
      setDetailLoading(false);
      setLeadFollowUpsLoading(false);
    }
  }

  function openFollowUpForLead(lead: Lead) {
    setDetailOpen(false);
    setSelectedLead(null);
    setScheduleLeadId(lead.id);
    setActivePage("followups");
    setMobileNavOpen(false);
  }

  async function readNotification(notification: Notification) {
    if (notification.related_type === "follow_up") {
      setActivePage("followups");
      setNotificationPanelOpen(false);
    }
    if (notification.is_read) return;
    try {
      await markNotificationRead(notification.id);
      await loadNotifications();
    } catch (readError) {
      setNotificationError(readError instanceof Error ? readError.message : "Unable to update notification.");
    }
  }

  async function readAllNotifications() {
    try {
      await markAllNotificationsRead();
      await loadNotifications();
    } catch (readError) {
      setNotificationError(readError instanceof Error ? readError.message : "Unable to update notifications.");
    }
  }

  const selectedCompany = companies.find((company) => company.id === selectedCompanyId);
  const isVioletDashboard = activePage === "dashboard";

  if (authChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F4E9] p-6 text-[#2B1D2B]">
        <div className="flex items-center gap-3 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] px-6 py-4 shadow-[0_12px_32px_-16px_rgba(80,45,85,0.22)]">
          <LoaderCircle size={18} className="animate-spin text-[#935073]" />
          <span className="text-sm font-medium text-[#502D55]">
            Verifying your SalesGenie session…
          </span>
        </div>
      </div>
    );
  }

  if (appView === "landing") {
    return (
      <LandingPage
        onOpenSignIn={() => navigateToView(sessionUser ? "workspace" : "signin")}
        onOpenRegister={() =>
          navigateToView(sessionUser ? "workspace" : "register")
        }
        isEntered={Boolean(sessionUser)}
        onOpenWorkspace={enterWorkspace}
      />
    );
  }

  if (
    appView === "signin" ||
    appView === "register" ||
    appView === "forgot-password" ||
    appView === "reset-password" ||
    !sessionUser
  ) {
    const authMode: AuthMode =
      appView === "register"
        ? "register"
        : appView === "forgot-password"
          ? "forgot"
          : appView === "reset-password"
            ? "reset"
            : "signin";
    return (
      <AuthPages
        key={`${authMode}:${resetToken}`}
        initialMode={authMode}
        notice={authNotice}
        resetToken={resetToken}
        onModeChange={(nextMode) => {
          if (nextMode === "forgot") {
            navigateToView("forgot-password");
          } else if (nextMode === "reset") {
            navigateToView("reset-password");
          } else {
            navigateToView(nextMode);
          }
        }}
        onBackHome={returnToLanding}
        onAuthenticated={handleAuthenticated}
        onResetSuccess={(message) => {
          setSessionUser(null);
          resetWorkspaceState();
          setResetToken("");
          setAuthNotice(message);
          navigateToView("signin");
        }}
      />
    );
  }

  return (
    <div
      key={sessionUser.id}
      className={`violet-dusk-dashboard violet-dusk-shell flex bg-[#F8F4E9] text-[#2B1D2B] ${
        isVioletDashboard
          ? "min-h-screen overflow-x-clip"
          : "min-h-screen overflow-x-clip md:h-screen md:overflow-hidden"
      }`}
    >
      {/* Desktop & Tablet Permanent Sidebar */}
      <aside
        className={`hidden h-screen w-56 shrink-0 flex-col overflow-hidden bg-[#502D55] text-white md:flex lg:w-60 ${
          isVioletDashboard ? "sticky top-0" : "relative"
        }`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 240 220"
          className="pointer-events-none absolute bottom-0 left-0 h-44 w-full"
          preserveAspectRatio="none"
        >
          <path
            d="M0,130 C70,75 155,155 240,105 L240,220 L0,220 Z"
            fill="#935073"
            fillOpacity="0.24"
          />
          <path
            d="M0,170 C90,125 170,190 240,150 L240,220 L0,220 Z"
            fill="#935073"
            fillOpacity="0.16"
          />
        </svg>
        <div className="relative z-10 px-5 py-5">
          <button
            type="button"
            onClick={returnToLanding}
            title="Return to SalesGenie Home"
            className="flex w-full items-center justify-start gap-2.5 text-left transition-opacity hover:opacity-90"
          >
            <Sparkles size={20} className="shrink-0 text-[#F6DBC0]" />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">
                SalesGenie
              </h1>
              {activePage !== "dashboard" && (
                <p className="mt-0.5 text-[10px] tracking-[0.18em] text-[#EADBE7]/80">
                  SALES INTELLIGENCE
                </p>
              )}
            </div>
          </button>
        </div>
        <nav aria-label="Workspace" className="relative z-10 flex-1 space-y-1.5 px-3 py-4">
          {navigation.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            const buttonClasses = active
              ? "text-white shadow-sm"
              : "text-[#EADBE7]/85 hover:bg-white/10 hover:text-white";
            return (
              <button
                key={item.id}
                type="button"
                aria-label={item.name}
                aria-current={active ? "page" : undefined}
                onClick={() => navigatePage(item.id)}
                style={
                  active
                    ? {
                        background:
                          "linear-gradient(90deg, rgba(147, 80, 115, 0.85) 0%, rgba(147, 80, 115, 0.42) 100%)",
                      }
                    : undefined
                }
                className={`flex w-full items-center justify-start gap-3 rounded-xl px-3.5 py-2.5 text-sm transition ${buttonClasses}`}
              >
                <Icon size={18} />
                <span>{item.name}</span>
              </button>
            );
          })}
        </nav>
        <div className="relative z-10 border-t border-white/10 px-5 py-4 text-left text-xs text-[#EADBE7]">
          <div className="flex items-start gap-2">
            <Sparkles size={14} className="mt-0.5 shrink-0 text-[#F6DBC0]" />
            <span className="leading-4">
              Smarter Leads.
              <br />
              Stronger Growth.
            </span>
          </div>
        </div>
      </aside>

      {/* Mobile Slide-Out Navigation Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 flex md:hidden"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setMobileNavOpen(false);
            }
          }}
        >
          <div
            aria-hidden="true"
            className="fixed inset-0 bg-[#2B1D2B]/45 backdrop-blur-[2px]"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Mobile Navigation"
            className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col overflow-hidden bg-[#502D55] text-white shadow-2xl"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 240 220"
              className="pointer-events-none absolute bottom-0 left-0 h-44 w-full"
              preserveAspectRatio="none"
            >
              <path
                d="M0,130 C70,75 155,155 240,105 L240,220 L0,220 Z"
                fill="#935073"
                fillOpacity="0.24"
              />
              <path
                d="M0,170 C90,125 170,190 240,150 L240,220 L0,220 Z"
                fill="#935073"
                fillOpacity="0.16"
              />
            </svg>
            <div className="relative z-10 flex items-center justify-between border-b border-white/10 px-4 py-4">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  returnToLanding();
                }}
                className="flex items-center gap-2.5 text-left"
              >
                <Sparkles size={20} className="shrink-0 text-[#F6DBC0]" />
                <div>
                  <span className="block text-lg font-bold tracking-tight text-white">
                    SalesGenie
                  </span>
                  <span className="block text-[10px] tracking-[0.18em] text-[#EADBE7]/80">
                    SALES INTELLIGENCE
                  </span>
                </div>
              </button>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileNavOpen(false)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#F6DBC0] transition hover:bg-white/10 hover:text-white"
              >
                <X size={20} />
              </button>
            </div>
            <nav aria-label="Mobile workspace" className="relative z-10 flex-1 space-y-1.5 overflow-y-auto px-3 py-4">
              {navigation.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                const buttonClasses = active
                  ? "text-white shadow-sm"
                  : "text-[#EADBE7]/85 hover:bg-white/10 hover:text-white";
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => navigatePage(item.id)}
                    style={
                      active
                        ? {
                            background:
                              "linear-gradient(90deg, rgba(147, 80, 115, 0.85) 0%, rgba(147, 80, 115, 0.42) 100%)",
                          }
                        : undefined
                    }
                    className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${buttonClasses}`}
                  >
                    <Icon size={18} />
                    <span>{item.name}</span>
                  </button>
                );
              })}
            </nav>
            <div className="relative z-10 border-t border-white/10 p-4 text-xs text-[#EADBE7]">
              <div className="mb-3 flex items-center gap-2.5 rounded-xl bg-white/10 px-3 py-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#935073] text-xs font-bold text-[#F6DBC0]">
                  {userInitials(sessionUser.full_name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-white">{sessionUser.full_name}</p>
                  <p className="truncate text-[11px] text-[#EADBE7]/80">{sessionUser.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#935073] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#935073]/85"
              >
                <LogOut size={14} />
                Logout
              </button>
            </div>
          </aside>
        </div>
      )}

      <main className="relative isolate flex min-w-0 flex-1 flex-col">
        <AuroraBackground />
        <header
          className={`vd-workspace-header z-30 flex min-h-[4.25rem] shrink-0 flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 sm:px-6 lg:flex-nowrap lg:py-0 lg:pt-2 ${
            isVioletDashboard ? "sticky top-0" : "relative"
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              aria-label="Open navigation menu"
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen(true)}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#E9DCD5] bg-[#FFFCF7] text-[#502D55] shadow-[0_2px_10px_-6px_rgba(80,45,85,0.14)] transition hover:border-[#935073] hover:bg-[#F0E5ED] md:hidden"
            >
              <Menu size={18} />
            </button>
            <label className="relative flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-3.5 shadow-[0_2px_10px_-6px_rgba(80,45,85,0.14)] focus-within:border-[#935073] lg:max-w-md sm:px-4">
            <span className="sr-only">
              {isVioletDashboard
                ? "Search leads and companies on dashboard"
                : activePage === "followups"
                  ? "Search scheduled follow-ups, leads, and companies"
                  : activePage === "conversations"
                    ? "Search conversations, leads, and companies"
                    : activePage === "prediction"
                      ? "Filter forecast months or metrics"
                      : "Search leads and companies"}
            </span>
            <Search size={16} className="shrink-0 text-[#765F76]" />
            <input
              type="search"
              value={
                isVioletDashboard
                  ? dashboardSearch
                  : activePage === "leads"
                    ? leadSearch
                    : activePage === "followups"
                      ? followupSearch
                      : activePage === "intelligence"
                        ? intelligenceSearch
                        : activePage === "conversations"
                          ? conversationSearch
                          : activePage === "outreach"
                            ? outreachSearch
                            : activePage === "scoring"
                              ? scoringSearch
                              : predictionSearch
              }
              onChange={(event) => {
                const next = event.target.value;
                if (isVioletDashboard) setDashboardSearch(next);
                else if (activePage === "leads") setLeadSearch(next);
                else if (activePage === "followups") setFollowupSearch(next);
                else if (activePage === "intelligence") setIntelligenceSearch(next);
                else if (activePage === "conversations") setConversationSearch(next);
                else if (activePage === "outreach") setOutreachSearch(next);
                else if (activePage === "scoring") setScoringSearch(next);
                else setPredictionSearch(next);
              }}
              placeholder={
                activePage === "followups"
                  ? "Search follow-ups, leads, companies..."
                  : activePage === "conversations"
                    ? "Search conversations, leads, companies..."
                    : activePage === "prediction"
                      ? "Filter forecast months (e.g. Jan, 2027)..."
                      : "Search leads, companies..."
              }
              className="violet-dusk-search w-full min-w-0 bg-transparent text-sm text-[#2B1D2B] outline-none placeholder:text-[#765F76]"
            />
          </label>
          </div>
          <div className="flex w-full flex-wrap items-center justify-end gap-2 lg:w-auto lg:flex-nowrap lg:gap-2.5">
            {activePage !== "leads" && activePage !== "prediction" && (
              <CompanySelector
                companies={companies}
                value={selectedCompanyId}
                onChange={selectCompany}
                label="Select company workspace"
                sort={companySort}
                onSortChange={setCompanySort}
                buttonClassName="flex h-10 max-w-36 min-w-0 items-center justify-between gap-2 rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-3 text-xs text-[#2B1D2B] outline-none hover:border-[#935073] focus:border-[#502D55] sm:max-w-52 sm:px-3.5 sm:text-sm"
              />
            )}
            <button
              type="button"
              aria-label="Open Coactive AI Agent"
              aria-expanded={agentDrawerOpen}
              onClick={() => {
                setAgentDrawerOpen(true);
                if (!agentBrief && !agentBriefLoading) {
                  void loadAgentBrief();
                }
              }}
              className="relative inline-flex h-10 items-center gap-1.5 rounded-full border border-[#935073]/35 bg-[#EADBE7]/70 px-3 text-xs font-semibold text-[#502D55] transition hover:bg-[#502D55] hover:text-white sm:px-3.5"
            >
              <Sparkles size={15} className="shrink-0" />
              <span className="hidden md:inline">AI Copilot</span>
              {agentBrief && agentBrief.insights.length > 0 && (
                <span className="rounded-full bg-[#935073] px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                  {agentBrief.insights.length}
                </span>
              )}
            </button>
            <button
              type="button"
              aria-label="Refresh workspace data"
              onClick={() => void refreshWorkspace()}
              disabled={loading || dashboardLoading}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E9DCD5] bg-[#FFFCF7] text-[#765F76] transition hover:border-[#935073] hover:bg-[#F0E5ED] hover:text-[#502D55] disabled:opacity-50"
            >
              <RefreshCw size={17} className={loading || dashboardLoading ? "animate-spin" : ""} />
            </button>
            <button
              type="button"
              aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
              aria-pressed={theme === "dark"}
              onClick={() => setTheme((current) => current === "light" ? "dark" : "light")}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E9DCD5] bg-[#FFFCF7] text-[#765F76] transition hover:border-[#935073] hover:bg-[#F0E5ED] hover:text-[#502D55]"
            >
              {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            <button
              type="button"
              aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
              aria-expanded={notificationPanelOpen}
              onClick={() => {
                setNotificationPanelOpen((open) => !open);
                if (!notificationPanelOpen) {
                  setNotificationLoading(true);
                  void loadNotifications();
                }
              }}
              className="relative flex h-10 w-10 items-center justify-center rounded-full border border-[#E9DCD5] bg-[#FFFCF7] text-[#765F76] transition hover:border-[#935073] hover:bg-[#F0E5ED] hover:text-[#502D55]"
            >
              <Bell size={18} />
              {unreadCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-[#935073] px-1 text-center text-[10px] font-semibold leading-4 text-white">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </button>
            <div className="flex items-center gap-2 rounded-full border border-[#E9DCD5] bg-[#FFFCF7] py-1 pl-1.5 pr-1.5 shadow-[0_2px_10px_-6px_rgba(80,45,85,0.14)]">
              <span
                title={sessionUser.email}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#502D55] text-xs font-bold text-[#F6DBC0]"
              >
                {userInitials(sessionUser.full_name)}
              </span>
              <span className="hidden max-w-28 truncate text-xs font-semibold text-[#2B1D2B] sm:inline">
                {sessionUser.full_name}
              </span>
              <button
                type="button"
                aria-label="Logout"
                onClick={() => void handleLogout()}
                className="inline-flex items-center gap-1 rounded-full bg-[#EADBE7]/65 px-2.5 py-1 text-xs font-semibold text-[#502D55] transition hover:bg-[#502D55] hover:text-white"
              >
                <LogOut size={13} />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          </div>
        </header>

        <div
          className={
            isVioletDashboard
              ? "flex-1 overflow-x-clip"
              : "min-h-0 flex-1 overflow-x-hidden md:overflow-y-auto"
          }
        >
          <div className="mx-auto max-w-[1500px] space-y-5 px-4 pb-8 pt-3 sm:px-6">
            {error && activePage !== "dashboard" && (
              <p role="alert" className="rounded-xl border border-[#935073]/30 bg-[#EADBE7]/55 px-4 py-2.5 text-sm text-[#502D55]">{error}</p>
            )}
            {activePage === "dashboard" && (
              <DashboardPage
                data={dashboard}
                leads={visibleLeads}
                loading={loading || dashboardLoading}
                error={error || dashboardError}
                searchQuery={dashboardSearch}
                selectedCompanyName={selectedCompany?.company_name}
                startDate={dashboardStartDate}
                endDate={dashboardEndDate}
                onChangeDateRange={changeDashboardDateRange}
                onRefreshDashboard={() => void refreshWorkspace()}
                onSelectCompany={selectCompany}
                onSelectStatus={(status) => {
                  setLeadStatusFilter(status);
                  setActivePage("leads");
                }}
                onViewLead={(lead) => void viewLead(lead)}
                onOpenLeads={() => {
                  setLeadStatusFilter("ALL");
                  setActivePage("leads");
                }}
                onOpenInsights={() => setActivePage("intelligence")}
                onOpenSalesPrediction={() => setActivePage("prediction")}
              />
            )}
            {activePage === "leads" && (
              <LeadManagementPage
                leads={visibleLeads}
                companies={companies}
                selectedCompanyId={selectedCompanyId}
                companySort={companySort}
                onCompanySortChange={setCompanySort}
                leadSort={leadSort}
                onLeadSortChange={setLeadSort}
                initialStatusFilter={leadStatusFilter}
                searchQuery={leadSearch}
                onSearchQueryChange={setLeadSearch}
                loading={loading}
                error={error}
                onRefresh={() => void refreshWorkspace()}
                onImportComplete={() => void refreshWorkspace()}
                onCompanyImportComplete={() => void refreshWorkspace()}
                onCompanyChange={selectCompany}
                onSave={saveLead}
                onDelete={removeLead}
                onView={(lead) => void viewLead(lead)}
                onScheduleFollowUp={(lead) => openFollowUpForLead(lead)}
              />
            )}
            {activePage === "followups" && (
              <FollowUpsPage
                key={scheduleLeadId || "followups"}
                leads={visibleLeads}
                companies={companies}
                selectedCompanyId={selectedCompanyId}
                searchQuery={followupSearch}
                preselectedLeadId={scheduleLeadId}
                onClearPreselectedLead={() => setScheduleLeadId("")}
                onWorkspaceMutated={refreshWorkspace}
              />
            )}
            {activePage === "intelligence" && (
              <LeadIntelligencePage
                key={selectedCompanyId}
                leads={visibleLeads}
                companies={companies}
                selectedCompanyId={selectedCompanyId}
                searchQuery={intelligenceSearch}
                onRefresh={() => void refreshWorkspace()}
              />
            )}
            {activePage === "conversations" && (
              <ConversationsPage
                key={selectedCompanyId}
                leads={visibleLeads}
                companies={companies}
                selectedCompanyId={selectedCompanyId}
                searchQuery={conversationSearch}
                onRefresh={() => void refreshWorkspace()}
              />
            )}
            {activePage === "outreach" && (
              <OutreachPage
                key={selectedCompanyId}
                leads={visibleLeads}
                companies={companies}
                selectedCompanyId={selectedCompanyId}
                searchQuery={outreachSearch}
                onRefresh={() => void refreshWorkspace()}
              />
            )}
            {activePage === "scoring" && (
              <LeadScoringPage
                key={selectedCompanyId}
                leads={visibleLeads}
                companies={companies}
                selectedCompanyId={selectedCompanyId}
                searchQuery={scoringSearch}
                onRefresh={() => void refreshWorkspace()}
              />
            )}
            {activePage === "prediction" && (
              <SalesPredictionPage
                searchQuery={predictionSearch}
                onOpenDashboard={() => setActivePage("dashboard")}
              />
            )}
          </div>
        </div>
      </main>

      {notificationPanelOpen && (
        <NotificationPanel
          notifications={notifications}
          unreadCount={unreadCount}
          loading={notificationLoading}
          error={notificationError}
          onRead={(notification) => void readNotification(notification)}
          onReadAll={() => void readAllNotifications()}
        />
      )}

      <CoactiveAgentDrawer
        open={agentDrawerOpen}
        onClose={() => setAgentDrawerOpen(false)}
        userId={sessionUser.id}
        userName={sessionUser.full_name}
        activePage={activePage}
        selectedCompanyId={selectedCompanyId}
        onNavigatePage={(page) => setActivePage(page)}
        onWorkspaceMutated={refreshWorkspace}
        brief={agentBrief}
        briefLoading={agentBriefLoading}
        briefError={agentBriefError}
        onReloadBrief={loadAgentBrief}
      />

      {detailOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#2B1D2B]/45 p-4" onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            setDetailOpen(false);
            setSelectedLead(null);
          }
        }}>
          <section role="dialog" aria-modal="true" aria-labelledby="lead-details-title" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-[#E9DCD5] pb-3">
              <h2 id="lead-details-title" className="text-lg font-semibold text-[#2B1D2B]">Lead details</h2>
              <button type="button" aria-label="Close lead details" onClick={() => {
                setDetailOpen(false);
                setSelectedLead(null);
              }} className="rounded-xl p-2 text-[#765F76] transition hover:bg-[#F0E5ED] hover:text-[#502D55]"><X size={18} /></button>
            </div>
            {detailLoading ? (
              <p className="flex items-center gap-2 py-8 text-sm text-[#765F76]"><LoaderCircle size={17} className="animate-spin text-[#935073]" /> Loading lead details…</p>
            ) : detailError ? (
              <p role="alert" className="rounded-xl border border-[#935073]/30 bg-[#EADBE7]/55 p-3.5 text-sm text-[#502D55]">{detailError}</p>
            ) : selectedLead ? (
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DetailField label="Name" value={`${selectedLead.first_name} ${selectedLead.last_name}`} />
                <DetailField label="Email" value={selectedLead.email} />
                <DetailField label="Phone" value={selectedLead.phone || "Not provided"} />
                <DetailField label="Company" value={selectedCompany?.company_name ?? selectedLead.company_name} />
                <DetailField label="Job title" value={selectedLead.job_title || "Not provided"} />
                <DetailField label="Status" value={selectedLead.status} />
                <DetailField
                  label="Deal value"
                  value={
                    typeof selectedLead.deal_value === "number"
                      ? `$${selectedLead.deal_value.toLocaleString()}`
                      : "Not recorded"
                  }
                />
                <DetailField
                  label="First response"
                  value={
                    selectedLead.first_response_at
                      ? new Date(selectedLead.first_response_at).toLocaleString()
                      : "Not recorded"
                  }
                />
                <DetailField
                  label="Converted at"
                  value={
                    selectedLead.converted_at
                      ? new Date(selectedLead.converted_at).toLocaleString()
                      : "Not converted"
                  }
                />
                <DetailField label="Created" value={new Date(selectedLead.created_at).toLocaleString()} />
                <div className="sm:col-span-2"><DetailField label="Notes" value={selectedLead.notes || "No notes"} /></div>
                <div className="sm:col-span-2 rounded-xl border border-[#E9DCD5]/75 bg-[#F8F4E9]/45 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[#765F76]">
                      Follow-up History ({leadFollowUps.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => openFollowUpForLead(selectedLead)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#935073] px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-[#502D55]"
                    >
                      <CalendarClock size={12} />
                      Schedule Follow-up
                    </button>
                  </div>
                  {leadFollowUpsLoading ? (
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-[#765F76]">
                      <LoaderCircle size={12} className="animate-spin text-[#935073]" />
                      Loading follow-up history…
                    </p>
                  ) : leadFollowUps.length === 0 ? (
                    <p className="mt-2 text-xs text-[#765F76]">
                      No follow-ups scheduled for this lead yet.
                    </p>
                  ) : (
                    <ul className="mt-2.5 space-y-2">
                      {leadFollowUps.slice(0, 6).map((item) => (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[#2B1D2B]">
                              {item.title}
                            </p>
                            <p className="text-[11px] text-[#765F76]">
                              {item.channel} • {new Date(item.scheduled_at).toLocaleString()}
                            </p>
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              item.status === "COMPLETED"
                                ? "bg-emerald-50 text-emerald-800"
                                : item.is_overdue
                                  ? "bg-rose-50 text-rose-800"
                                  : "bg-[#EADBE7] text-[#502D55]"
                            }`}
                          >
                            {item.is_overdue && item.status === "PENDING"
                              ? "OVERDUE"
                              : item.status}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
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
    <div className="rounded-xl border border-[#E9DCD5]/75 bg-[#F8F4E9]/55 px-3.5 py-2.5">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#765F76]">{label}</dt>
      <dd className="mt-1 break-words text-sm text-[#2B1D2B]">{value}</dd>
    </div>
  );
}
