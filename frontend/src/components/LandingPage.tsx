import {
  ArrowRight,
  BarChart2,
  BarChart3,
  Bell,
  Bot,
  BrainCircuit,
  Check,
  ChevronDown,
  Database,
  DollarSign,
  LayoutDashboard,
  Lock,
  Mail,
  Menu,
  MessageSquare,
  Play,
  Rocket,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Upload,
  Users,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { DEMO_CHAPTERS, DEMO_VIDEO_POSTER } from "./demoConfig";
import { DemoVideoModal } from "./DemoVideoModal";

interface LandingPageProps {
  onOpenSignIn: () => void;
  onOpenRegister?: () => void;
  isEntered?: boolean;
  onOpenWorkspace?: (initialTab?: "dashboard" | "prediction" | "conversations") => void;
}

const NAV_LINKS = [
  { id: "features", label: "Features" },
  { id: "how-it-works", label: "How It Works" },
  { id: "ai-agent", label: "AI Agent" },
  { id: "demo", label: "Demo" },
  { id: "pricing", label: "Pricing" },
  { id: "faq", label: "FAQ" },
] as const;

const FEATURE_STRIP_ITEMS = [
  {
    title: "Sales Analytics",
    description: "Track performance in real-time",
    icon: BarChart3,
  },
  {
    title: "AI Insights",
    description: "Get intelligent business insights",
    icon: BrainCircuit,
  },
  {
    title: "Sales Prediction",
    description: "Forecast future revenue with ML",
    icon: TrendingUp,
  },
  {
    title: "Smart Follow-ups",
    description: "Manage leads and prioritize opportunities",
    icon: Target,
  },
  {
    title: "Grow Faster",
    description: "Make data-driven decisions",
    icon: Rocket,
  },
] as const;

const PLATFORM_FEATURES = [
  {
    title: "CRM Lead & Pipeline Control",
    description:
      "Organize companies, contacts, deal values, and pipeline stages from New Leads through Closed Won with live KPI tracking.",
    icon: Users,
    accent: "bg-[#EADBE7] text-[#502D55]",
  },
  {
    title: "AI Lead Scoring & Intelligence",
    description:
      "Evaluate lead readiness transparently with qualification scoring, company intelligence analysis, and next-step guidance.",
    icon: BrainCircuit,
    accent: "bg-[#F6DBC0]/80 text-[#502D55]",
  },
  {
    title: "Conversation Intelligence",
    description:
      "Analyze meeting and call transcripts to extract executive summaries, sentiment, buying signals, objections, and action items.",
    icon: MessageSquare,
    accent: "bg-[#EADBE7] text-[#935073]",
  },
  {
    title: "Dataset Analytics & Forecasting",
    description:
      "Upload CSV or Excel sales datasets to explore interactive revenue, profit, product, and ML Ridge time-series forecasts.",
    icon: Database,
    accent: "bg-[#F6DBC0]/80 text-[#502D55]",
  },
  {
    title: "Personalized AI Outreach",
    description:
      "Generate reviewable, context-aware email drafts and automated follow-up recommendations grounded in saved CRM data.",
    icon: Mail,
    accent: "bg-[#EADBE7] text-[#502D55]",
  },
  {
    title: "Multi-User Workspace Security",
    description:
      "Designed for isolated customer workspaces where every team accesses only its own leads, datasets, and AI recommendations.",
    icon: ShieldCheck,
    accent: "bg-[#F6DBC0]/80 text-[#502D55]",
  },
] as const;

const HOW_IT_WORKS_STEPS = [
  {
    step: "01",
    title: "Create Your Workspace",
    description:
      "Sign in to your dedicated SalesGenie account to organize leads, companies, and sales data in one calm workspace.",
    icon: Lock,
  },
  {
    step: "02",
    title: "Import CRM & Sales Datasets",
    description:
      "Bring in leads via CSV/Excel import, HubSpot sync, or upload transaction datasets for instant schema detection.",
    icon: Upload,
  },
  {
    step: "03",
    title: "Analyze Trends & Predict Revenue",
    description:
      "Surface conversion bottlenecks, score lead readiness, summarize meetings, and run ML sales & revenue forecasts.",
    icon: TrendingUp,
  },
  {
    step: "04",
    title: "Act with Coactive AI",
    description:
      "Ask natural-language questions, review prioritized follow-ups, and confirm suggested next steps with full control.",
    icon: Sparkles,
  },
] as const;

const WHY_BENEFITS = [
  "Unified CRM & Sales Data",
  "AI-Powered Analytics",
  "Predictive Insights",
  "Intuitive Dashboard",
] as const;

const AGENT_SCENARIOS = [
  {
    id: "pipeline",
    label: "Prioritize Leads",
    prompt: "Which qualified leads need follow-up this week?",
    response:
      "3 high-score leads in Qualified and Proposal stages have open follow-up windows totaling $148K in pipeline value. I recommend prioritizing the top warm enterprise lead first via email.",
    insight: "Proactive Alert: Avg. response time improved 14% after recent follow-ups.",
    actionLabel: "Proposed Action: Draft personalized follow-up email (Requires your confirmation)",
  },
  {
    id: "revenue",
    label: "Analyze Revenue",
    prompt: "What drove last quarter's top product revenue?",
    response:
      "Based on your uploaded sales dataset, CRM Core Suite generated the highest share at 40% of total revenue with strong margin stability across North America and EMEA.",
    insight: "Dataset Signal: Next 6-month Ridge forecast projects +11.4% revenue growth.",
    actionLabel: "Proposed Action: Open Sales Prediction for horizon breakdown",
  },
  {
    id: "meetings",
    label: "Review Meetings",
    prompt: "Any open action items from recent buyer calls?",
    response:
      "2 high-priority action items remain open from recent discovery calls: send security architecture overview and confirm Q2 pilot pricing schedule.",
    insight: "Buying Signal: Positive sentiment detected around API integration timeline.",
    actionLabel: "Proposed Action: Mark discovery action item IN_PROGRESS (Confirm before saving)",
  },
] as const;

const PRICING_TIERS = [
  {
    name: "Starter",
    badge: "For Solo Founders",
    monthlyPrice: "$0",
    annualPrice: "$0",
    period: "/month",
    description:
      "Explore SalesGenie lead management, dataset analytics, and core AI intelligence tools.",
    features: [
      "Up to 250 CRM leads & 50 companies",
      "CSV & Excel dataset upload preview",
      "Core pipeline & lead scoring dashboard",
      "AI insights & draft generation preview",
    ],
    cta: "Get Started",
    highlighted: false,
  },
  {
    name: "Growth",
    badge: "Most Popular",
    monthlyPrice: "$49",
    annualPrice: "$39",
    period: "/user/month",
    description:
      "Built for active revenue teams combining CRM automation, forecasting, and Coactive AI.",
    features: [
      "Unlimited leads, companies & pipelines",
      "Full ML sales & revenue forecasting",
      "Conversation transcript intelligence",
      "Coactive AI Agent & priority follow-ups",
      "HubSpot contact & engagement sync",
    ],
    cta: "Get Started",
    highlighted: true,
  },
  {
    name: "Enterprise",
    badge: "Custom Scale",
    monthlyPrice: "Custom",
    annualPrice: "Custom",
    period: "",
    description:
      "Tailored deployment, governance controls, and dedicated onboarding for larger sales orgs.",
    features: [
      "Isolated multi-team workspaces",
      "Custom dataset capacity & SLA support",
      "Audit-friendly human confirmation flows",
      "Dedicated onboarding & solution support",
    ],
    cta: "Get Started",
    highlighted: false,
  },
] as const;

const FAQ_ITEMS = [
  {
    question: "What makes SalesGenie different from a standard CRM?",
    answer:
      "SalesGenie unifies CRM pipeline management, conversation transcript intelligence, CSV/Excel transaction analytics, ML sales forecasting, and a Coactive AI assistant in one cohesive workspace—eliminating tab switching between BI tools and sales trackers.",
  },
  {
    question: "How does the Coactive AI Agent avoid unwanted actions?",
    answer:
      "The Coactive AI Agent analyzes your live leads, conversations, and uploaded datasets to recommend priorities and next steps, but every state-changing task requires explicit user confirmation before any record is updated.",
  },
  {
    question: "What file formats are supported for Dataset Analytics and Forecasting?",
    answer:
      "You can upload .csv, .xlsx, and .xls files. SalesGenie automatically previews detected columns, validates date and revenue fields, generates KPIs and visual charts, and runs Ridge regression forecasts when enough monthly history is available.",
  },
  {
    question: "Does SalesGenie work with existing HubSpot data?",
    answer:
      "Yes. Connected workspaces can check HubSpot status, pull companies, contacts, meetings, calls, and notes into SalesGenie, and sync newly created leads safely while preserving local records.",
  },
  {
    question: "Can I use SalesGenie on tablet and mobile devices?",
    answer:
      "Yes. Both this landing experience and the SalesGenie workspace adapt responsively across desktop, tablet, and mobile screens with touch-friendly controls and collapsible navigation.",
  },
] as const;

const TRUST_AVATARS = [
  { initials: "PS", bg: "#EADBE7", fg: "#502D55" },
  { initials: "AM", bg: "#F6DBC0", fg: "#502D55" },
  { initials: "ML", bg: "#935073", fg: "#FFFCF7" },
  { initials: "DB", bg: "#FFFCF7", fg: "#502D55" },
] as const;

const PREVIEW_SIDEBAR = [
  { label: "Dashboard", icon: LayoutDashboard, active: true },
  { label: "Lead Management", icon: Users, active: false },
  { label: "Lead Intelligence", icon: BrainCircuit, active: false },
  { label: "Conversations", icon: MessageSquare, active: false },
  { label: "AI Outreach", icon: Mail, active: false },
  { label: "Lead Scoring", icon: Target, active: false },
  { label: "Settings", icon: Settings, active: false },
] as const;

function SalesGenieBolt({ size = 24 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex items-center justify-center rounded-xl bg-gradient-to-br from-[#935073] to-[#502D55] p-1.5 text-[#FFFCF7] shadow-xs"
    >
      <Zap size={Math.round(size * 0.72)} className="fill-current" />
    </span>
  );
}

function DashboardMockupPreview() {
  const trendPoints = [
    [12, 82],
    [48, 66],
    [84, 71],
    [122, 48],
    [158, 54],
    [196, 30],
    [232, 34],
    [264, 18],
  ];
  const polyline = trendPoints.map(([x, y]) => `${x},${y}`).join(" ");
  const area = `12,96 ${polyline} 264,96`;

  return (
    <div className="relative mx-auto w-full max-w-[600px] lg:ml-auto lg:mr-0">
      <div
        aria-hidden="true"
        className="pointer-events-none -top-3 -right-2 hidden sm:block sm:absolute"
      >
        <svg width="26" height="26" viewBox="0 0 26 26" fill="none">
          <path d="M5 10L12 3" stroke="#EADBE7" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M11 16L22 10" stroke="#EADBE7" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M14 22L23 21" stroke="#EADBE7" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </div>

      <div className="overflow-hidden rounded-[22px] border-[3px] border-white/25 bg-[#F8F4E9] text-[#2B1D2B] shadow-[0_24px_60px_-14px_rgba(24,10,28,0.65)] transition-transform duration-300 lg:-rotate-1 hover:lg:rotate-0">
        <div className="flex min-h-[325px]">
          <aside className="hidden w-[138px] shrink-0 flex-col bg-[#502D55] px-2.5 py-3 text-white sm:flex">
            <div className="mb-3.5 flex items-center gap-1.5 px-1.5">
              <Zap size={16} className="fill-[#FFFCF7] text-[#FFFCF7]" />
              <span className="text-[11px] font-bold tracking-tight">
                SalesGenie
              </span>
            </div>
            <div className="space-y-1">
              {PREVIEW_SIDEBAR.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.label}
                    className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[9px] font-medium ${
                      item.active
                        ? "bg-gradient-to-r from-[#935073] to-[#935073]/55 text-white shadow-xs"
                        : "text-[#EADBE7]/80"
                    }`}
                  >
                    <Icon size={11} className="shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </div>
                );
              })}
            </div>
          </aside>

          <div className="min-w-0 flex-1 space-y-2.5 bg-[#F8F4E9] p-3 sm:p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex h-7 flex-1 items-center gap-1.5 rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 text-[10px] text-[#765F76]">
                <Search size={11} className="shrink-0" />
                <span className="truncate">Search anything...</span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[#E9DCD5] bg-[#FFFCF7] text-[#765F76]">
                  <Bell size={11} />
                </span>
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#502D55] text-[10px] font-bold text-white">
                  S
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] p-2 sm:p-2.5">
                <div className="flex items-start justify-between gap-1">
                  <div className="min-w-0">
                    <p className="truncate text-[9px] font-medium text-[#765F76]">
                      Total Sales
                    </p>
                    <p className="mt-0.5 text-[11px] font-extrabold tracking-tight text-[#2B1D2B] sm:text-sm">
                      $248,750
                    </p>
                  </div>
                  <span className="hidden h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EADBE7] text-[#935073] sm:flex">
                    <TrendingUp size={11} />
                  </span>
                </div>
                <p className="mt-1 text-[9px] font-semibold text-[#502D55]">
                  ↑ 12.5%
                </p>
              </div>

              <div className="rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] p-2 sm:p-2.5">
                <div className="flex items-start justify-between gap-1">
                  <div className="min-w-0">
                    <p className="truncate text-[9px] font-medium text-[#765F76]">
                      Total Revenue
                    </p>
                    <p className="mt-0.5 text-[11px] font-extrabold tracking-tight text-[#2B1D2B] sm:text-sm">
                      $620,000
                    </p>
                  </div>
                  <span className="hidden h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F6DBC0] text-[#502D55] sm:flex">
                    <DollarSign size={11} />
                  </span>
                </div>
                <p className="mt-1 text-[9px] font-semibold text-[#502D55]">
                  ↑ 15.8%
                </p>
              </div>

              <div className="rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] p-2 sm:p-2.5">
                <div className="flex items-start justify-between gap-1">
                  <div className="min-w-0">
                    <p className="truncate text-[9px] font-medium text-[#765F76]">
                      Total Profit
                    </p>
                    <p className="mt-0.5 text-[11px] font-extrabold tracking-tight text-[#2B1D2B] sm:text-sm">
                      $372,500
                    </p>
                  </div>
                  <span className="hidden h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EADBE7] text-[#502D55] sm:flex">
                    <BarChart2 size={11} />
                  </span>
                </div>
                <p className="mt-1 text-[9px] font-semibold text-[#502D55]">
                  ↑ 14.2%
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1.25fr_1fr]">
              <div className="rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] p-2.5">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[10px] font-bold text-[#2B1D2B]">
                    Sales Trend
                  </span>
                  <span className="rounded-md bg-[#502D55] px-1.5 py-0.5 text-[8px] font-semibold text-white">
                    $246k
                  </span>
                </div>
                <svg
                  viewBox="0 0 280 105"
                  aria-hidden="true"
                  className="h-20 w-full"
                >
                  <defs>
                    <linearGradient id="mockTrendFill" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0%" stopColor="#935073" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="#935073" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>
                  {[25, 50, 75].map((y) => (
                    <line
                      key={y}
                      x1="8"
                      x2="270"
                      y1={y}
                      y2={y}
                      stroke="#E9DCD5"
                      strokeDasharray="2 2"
                      strokeWidth="1"
                    />
                  ))}
                  <polygon points={area} fill="url(#mockTrendFill)" />
                  <polyline
                    points={polyline}
                    fill="none"
                    stroke="#502D55"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {trendPoints.map(([x, y], idx) => (
                    <circle
                      key={idx}
                      cx={x}
                      cy={y}
                      r={idx === trendPoints.length - 1 ? 3.5 : 2.5}
                      fill="#935073"
                      stroke="#FFFCF7"
                      strokeWidth="1"
                    />
                  ))}
                </svg>
                <div className="flex justify-between px-1 text-[8px] text-[#765F76]">
                  <span>Jan</span>
                  <span>Feb</span>
                  <span>Mar</span>
                  <span>Apr</span>
                  <span>May</span>
                  <span>Jun</span>
                </div>
              </div>

              <div className="rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] p-2.5">
                <p className="mb-2 text-[10px] font-bold text-[#2B1D2B]">
                  Product Performance
                </p>
                <div className="flex items-center gap-2.5">
                  <div
                    aria-hidden="true"
                    className="relative h-16 w-16 shrink-0 rounded-full"
                    style={{
                      background:
                        "conic-gradient(#502D55 0% 40%, #935073 40% 75%, #F6DBC0 75% 100%)",
                    }}
                  >
                    <div className="absolute inset-3 rounded-full bg-[#FFFCF7]" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5 text-[9px]">
                    <div className="flex items-center justify-between gap-1">
                      <span className="flex items-center gap-1 truncate text-[#2B1D2B]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#502D55]" />
                        Software
                      </span>
                      <span className="font-semibold text-[#502D55]">40%</span>
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="flex items-center gap-1 truncate text-[#2B1D2B]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#935073]" />
                        Hardware
                      </span>
                      <span className="font-semibold text-[#502D55]">35%</span>
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="flex items-center gap-1 truncate text-[#2B1D2B]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#F6DBC0]" />
                        Services
                      </span>
                      <span className="font-semibold text-[#502D55]">25%</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] p-2.5">
                <div className="min-w-0">
                  <p className="text-[9px] font-bold text-[#2B1D2B]">
                    Top Salesperson
                  </p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EADBE7] text-[10px] font-bold text-[#502D55]">
                      PS
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[10px] font-semibold text-[#2B1D2B]">
                        Priya Sharma
                      </p>
                      <p className="text-[8px] font-semibold text-[#502D55]">
                        $98,750 · ↑ 18%
                      </p>
                    </div>
                  </div>
                </div>
                <svg width="46" height="24" viewBox="0 0 46 24" aria-hidden="true" className="shrink-0">
                  <polyline
                    points="2,20 12,14 22,16 32,8 44,4"
                    fill="none"
                    stroke="#935073"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] p-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-[9px] font-bold text-[#2B1D2B]">
                    Lead Conversion
                  </p>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-sm font-extrabold text-[#2B1D2B]">
                      72.5%
                    </span>
                    <span className="text-[8px] font-semibold text-[#502D55]">
                      ↑ 8.1%
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EADBE7]">
                    <div className="h-full w-[72.5%] rounded-full bg-[#935073]" />
                  </div>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EADBE7] text-[#502D55]">
                  <Target size={15} />
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function RobotPartnerIllustration() {
  return (
    <div className="relative mx-auto flex w-full max-w-[380px] items-center justify-center pt-4">
      <div className="absolute right-2 top-0 z-20 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3.5 py-1.5 text-center text-[11px] font-semibold leading-tight text-[#2B1D2B] shadow-[0_6px_18px_-8px_rgba(80,45,85,0.22)]">
        Your Sales
        <br />
        Growth Partner!
      </div>

      <svg
        width="20"
        height="20"
        viewBox="0 0 20 20"
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-9 text-[#502D55]/50"
      >
        <path d="M2 8L12 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M4 13L15 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>

      <svg
        viewBox="0 0 380 230"
        role="img"
        aria-label="SalesGenie AI robot holding a laptop in front of a rising bar chart"
        className="h-auto w-full"
      >
        <defs>
          <linearGradient id="robotBarGrad" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#502D55" />
            <stop offset="100%" stopColor="#935073" stopOpacity="0.85" />
          </linearGradient>
          <linearGradient id="robotSoftBar" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#935073" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#EADBE7" />
          </linearGradient>
        </defs>

        <path
          d="M52,188 C28,150 48,88 106,70 C156,54 196,20 264,34 C324,46 350,104 334,162 C320,204 282,210 210,208 L62,208 Z"
          fill="#EADBE7"
          fillOpacity="0.45"
        />

        <rect x="74" y="164" width="22" height="36" rx="4" fill="#EADBE7" />
        <rect x="104" y="148" width="22" height="52" rx="4" fill="#EADBE7" />
        <rect x="134" y="130" width="22" height="70" rx="4" fill="url(#robotSoftBar)" />
        <rect x="164" y="108" width="22" height="92" rx="4" fill="url(#robotSoftBar)" />
        <rect x="194" y="84" width="24" height="116" rx="4" fill="url(#robotBarGrad)" />

        <path
          d="M72 152 Q165 112 246 28"
          fill="none"
          stroke="#502D55"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <polygon points="252,20 235,28 247,39" fill="#502D55" />

        <ellipse cx="272" cy="204" rx="48" ry="8" fill="#EADBE7" />

        <rect
          x="240"
          y="142"
          width="64"
          height="54"
          rx="20"
          fill="#FFFCF7"
          stroke="#E9DCD5"
          strokeWidth="2.5"
        />
        <path
          d="M240 156 C224 160 222 174 234 176"
          fill="none"
          stroke="#FFFCF7"
          strokeWidth="12"
          strokeLinecap="round"
        />
        <path
          d="M240 156 C224 160 222 174 234 176"
          fill="none"
          stroke="#E9DCD5"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M304 156 C320 160 322 174 310 176"
          fill="none"
          stroke="#FFFCF7"
          strokeWidth="12"
          strokeLinecap="round"
        />
        <path
          d="M304 156 C320 160 322 174 310 176"
          fill="none"
          stroke="#E9DCD5"
          strokeWidth="2"
          strokeLinecap="round"
        />

        <line x1="272" y1="68" x2="272" y2="82" stroke="#502D55" strokeWidth="3" />
        <circle cx="272" cy="64" r="5" fill="#935073" />
        <rect x="225" y="102" width="12" height="24" rx="6" fill="#935073" />
        <rect x="307" y="102" width="12" height="24" rx="6" fill="#935073" />
        <rect
          x="233"
          y="82"
          width="78"
          height="58"
          rx="22"
          fill="#FFFCF7"
          stroke="#E9DCD5"
          strokeWidth="2.5"
        />
        <rect x="242" y="92" width="60" height="36" rx="14" fill="#2B1D2B" />
        <path
          d="M254 109 Q260 102 266 109"
          fill="none"
          stroke="#F6DBC0"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path
          d="M278 109 Q284 102 290 109"
          fill="none"
          stroke="#F6DBC0"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path
          d="M266 118 Q272 123 278 118"
          fill="none"
          stroke="#EADBE7"
          strokeWidth="2"
          strokeLinecap="round"
        />

        <polygon points="236,154 308,154 302,190 242,190" fill="#502D55" />
        <polygon points="240,157 304,157 299,186 245,186" fill="#6D3F73" />
        <path
          d="M273 164 L268 172 H273 L271 179 L277 170 H272 Z"
          fill="#F6DBC0"
        />
        <rect x="230" y="189" width="84" height="7" rx="3.5" fill="#935073" />
      </svg>
    </div>
  );
}

export default function LandingPage({
  onOpenSignIn,
  onOpenRegister,
  isEntered = false,
  onOpenWorkspace,
}: LandingPageProps) {
  const handleGetStarted = onOpenRegister ?? onOpenSignIn;
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeAgentScenario, setActiveAgentScenario] = useState<string>(
    AGENT_SCENARIOS[0].id,
  );
  const [annualBilling, setAnnualBilling] = useState(true);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [infoModal, setInfoModal] = useState<"privacy" | "terms" | "support" | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        setDemoModalOpen(false);
        setInfoModal(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  function scrollToSection(sectionId: string) {
    setMobileMenuOpen(false);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function handleDemoJump(tab: "dashboard" | "prediction" | "conversations") {
    setDemoModalOpen(false);
    if (isEntered && onOpenWorkspace) {
      onOpenWorkspace(tab);
      return;
    }
    onOpenSignIn();
  }

  const selectedScenario =
    AGENT_SCENARIOS.find((item) => item.id === activeAgentScenario) ??
    AGENT_SCENARIOS[0];

  return (
    <div className="min-h-screen overflow-x-clip bg-[#F8F4E9] text-[#2B1D2B]">
      {/* 1. RESPONSIVE TOP NAVIGATION BAR */}
      <header className="sticky top-0 z-40 border-b border-[#E9DCD5] bg-[#FFFCF7]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6 lg:px-8">
          <a
            href="#home"
            onClick={(event) => {
              event.preventDefault();
              scrollToSection("home");
            }}
            className="flex min-w-0 shrink-0 items-center gap-2 sm:gap-2.5"
          >
            <SalesGenieBolt size={24} />
            <span className="text-lg font-extrabold tracking-tight text-[#2B1D2B] sm:text-xl">
              SalesGenie
            </span>
          </a>

          <nav aria-label="Primary navigation" className="hidden items-center gap-6 lg:flex">
            {NAV_LINKS.map((link) => (
              <a
                key={link.id}
                href={`#${link.id}`}
                onClick={(event) => {
                  event.preventDefault();
                  scrollToSection(link.id);
                }}
                className="text-sm font-semibold text-[#765F76] transition hover:text-[#502D55]"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <button
              type="button"
              onClick={onOpenSignIn}
              className="hidden min-h-[38px] whitespace-nowrap rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-4 py-1.5 text-xs font-semibold text-[#2B1D2B] transition hover:border-[#935073] hover:bg-[#F0E5ED] sm:inline-flex sm:items-center sm:px-5 sm:text-sm"
            >
              {isEntered ? "Workspace" : "Sign In"}
            </button>
            <button
              type="button"
              onClick={handleGetStarted}
              className="inline-flex min-h-[36px] whitespace-nowrap items-center gap-1 rounded-full bg-[#502D55] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#935073] sm:min-h-[38px] sm:gap-1.5 sm:px-5 sm:py-2 sm:text-sm"
            >
              <span>{isEntered ? "Open App" : "Get Started"}</span>
              <ArrowRight size={14} className="shrink-0" />
            </button>
            <button
              type="button"
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((open) => !open)}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] text-[#502D55] transition hover:border-[#935073] hover:bg-[#F0E5ED] lg:hidden"
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Navigation Dropdown */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile navigation"
            className="border-t border-[#E9DCD5] bg-[#FFFCF7] px-4 py-3 shadow-lg lg:hidden"
          >
            <div className="flex flex-col gap-1">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.id}
                  href={`#${link.id}`}
                  onClick={(event) => {
                    event.preventDefault();
                    scrollToSection(link.id);
                  }}
                  className="flex min-h-[42px] items-center rounded-xl px-3 text-sm font-semibold text-[#2B1D2B] transition hover:bg-[#F0E5ED] hover:text-[#502D55]"
                >
                  {link.label}
                </a>
              ))}
              <div className="mt-2 flex flex-col gap-2 border-t border-[#E9DCD5] pt-3 sm:hidden">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenSignIn();
                  }}
                  className="min-h-[42px] w-full rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-4 py-2 text-sm font-semibold text-[#2B1D2B] transition hover:border-[#935073] hover:bg-[#F0E5ED]"
                >
                  {isEntered ? "Open Workspace" : "Sign In"}
                </button>
              </div>
            </div>
          </nav>
        )}
      </header>

      {/* 2. HERO SECTION */}
      <section
        id="home"
        className="relative overflow-hidden pb-24 pt-12 sm:pb-28 sm:pt-14 lg:pt-16"
        style={{
          background:
            "linear-gradient(125deg, #3D1F44 0%, #502D55 48%, #935073 100%)",
        }}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 1440 480"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
          preserveAspectRatio="none"
        >
          <path
            d="M0,320 C360,210 720,410 1440,220 L1440,480 L0,480 Z"
            fill="#935073"
            fillOpacity="0.35"
          />
          <path
            d="M0,400 C420,300 940,450 1440,320 L1440,480 L0,480 Z"
            fill="#EADBE7"
            fillOpacity="0.12"
          />
        </svg>

        <div className="relative z-10 mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 sm:px-6 lg:grid-cols-[0.95fr_1.05fr] lg:gap-12 lg:px-8">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-medium text-[#F6DBC0]">
              <Sparkles size={13} className="text-[#F6DBC0]" />
              AI-Powered Sales Intelligence SaaS
            </span>

            <h1 className="mt-5 text-4xl font-extrabold leading-[1.08] tracking-tight text-white sm:text-5xl lg:text-[54px]">
              Smarter Insights.
              <br />
              Higher{" "}
              <span className="text-[#EADBE7]">Conversions.</span>
            </h1>

            <p className="mt-4 max-w-lg text-sm leading-6 text-[#EADBE7]/90 sm:text-base">
              SalesGenie unifies CRM pipeline management, conversation
              intelligence, dataset analytics, ML revenue forecasting, and a
              coactive AI advisor inside one calm, multi-user platform.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleGetStarted}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#FFFCF7] px-6 py-3 text-sm font-semibold text-[#2B1D2B] shadow-md transition hover:bg-[#F6DBC0]"
              >
                <span>{isEntered ? "Enter Workspace" : "Get Started Free"}</span>
                <ArrowRight size={15} />
              </button>
              <button
                type="button"
                onClick={() => setDemoModalOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/35 bg-white/10 px-6 py-3 text-sm font-semibold text-white transition hover:bg-white/20"
              >
                <Play size={14} className="fill-current" />
                <span>Watch Demo</span>
              </button>
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <div className="flex -space-x-2.5">
                {TRUST_AVATARS.map((avatar) => (
                  <span
                    key={avatar.initials}
                    className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#502D55] text-[10px] font-bold shadow-xs"
                    style={{ backgroundColor: avatar.bg, color: avatar.fg }}
                  >
                    {avatar.initials}
                  </span>
                ))}
              </div>
              <span className="text-xs font-medium text-[#EADBE7] sm:text-sm">
                Trusted by modern revenue and sales intelligence teams
              </span>
            </div>
          </div>

          <div className="min-w-0">
            <DashboardMockupPreview />
          </div>
        </div>
      </section>

      {/* 3. FEATURE HIGHLIGHT STRIP + CORE FEATURES GRID */}
      <section
        id="features"
        aria-label="Key platform capabilities"
        className="relative z-20 mx-auto -mt-14 max-w-7xl scroll-mt-20 px-4 sm:-mt-16 sm:px-6 lg:px-8"
      >
        <div className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-5 shadow-[0_16px_42px_-16px_rgba(80,45,85,0.28)] sm:px-5">
          <div className="grid grid-cols-1 divide-y divide-[#E9DCD5] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-5 lg:divide-x">
            {FEATURE_STRIP_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="flex items-start gap-3.5 px-3 py-3 lg:px-4 lg:py-1"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EADBE7]/70 text-[#502D55]">
                    <Icon size={19} />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-[#2B1D2B]">
                      {item.title}
                    </h2>
                    <p className="mt-0.5 text-xs leading-4 text-[#765F76]">
                      {item.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="pt-14 sm:pt-16">
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-1 text-xs font-semibold text-[#502D55]">
              <Sparkles size={12} className="text-[#935073]" />
              Everything Revenue Teams Need
            </span>
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-[#2B1D2B] sm:text-4xl">
              Built for End-to-End{" "}
              <span className="text-[#935073]">Sales Execution</span>
            </h2>
            <p className="mt-3 text-sm leading-6 text-[#765F76] sm:text-base">
              Every module works together on live PostgreSQL records and
              uploaded datasets so insights flow directly into action.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PLATFORM_FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <article
                  key={feature.title}
                  className="flex h-full flex-col justify-between rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-6 shadow-[0_8px_24px_-14px_rgba(80,45,85,0.16)] transition hover:-translate-y-0.5 hover:border-[#935073]/55"
                >
                  <div>
                    <div
                      className={`inline-flex h-11 w-11 items-center justify-center rounded-xl ${feature.accent}`}
                    >
                      <Icon size={20} />
                    </div>
                    <h3 className="mt-4 text-base font-bold text-[#2B1D2B]">
                      {feature.title}
                    </h3>
                    <p className="mt-2 text-sm leading-6 text-[#765F76]">
                      {feature.description}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. HOW SALESGENIE WORKS */}
      <section
        id="how-it-works"
        className="mx-auto max-w-7xl scroll-mt-20 px-4 py-14 sm:px-6 sm:py-16 lg:px-8"
      >
        <div className="rounded-3xl border border-[#E9DCD5] bg-[#FFFCF7] p-6 shadow-[0_14px_38px_-18px_rgba(80,45,85,0.18)] sm:p-10">
          <div className="flex flex-col justify-between gap-4 border-b border-[#E9DCD5] pb-6 lg:flex-row lg:items-end">
            <div className="max-w-xl">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EADBE7]/70 px-3 py-1 text-xs font-semibold text-[#502D55]">
                How SalesGenie Works
              </span>
              <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-[#2B1D2B] sm:text-3xl">
                From Raw Sales Data to Prioritized Revenue Actions
              </h2>
            </div>
            <button
              type="button"
              onClick={handleGetStarted}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-2 self-start rounded-full bg-[#502D55] px-5 py-2 text-xs font-semibold text-white transition hover:bg-[#935073] sm:text-sm lg:self-auto"
            >
              <span>Start Your Workflow</span>
              <ArrowRight size={14} />
            </button>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {HOW_IT_WORKS_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="relative flex flex-col justify-between rounded-2xl border border-[#E9DCD5]/85 bg-[#F8F4E9]/55 p-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#EADBE7] text-[#502D55]">
                        <Icon size={17} />
                      </span>
                      <span className="text-xs font-extrabold tracking-widest text-[#935073]">
                        STEP {item.step}
                      </span>
                    </div>
                    <h3 className="mt-4 text-base font-bold text-[#2B1D2B]">
                      {item.title}
                    </h3>
                    <p className="mt-2 text-xs leading-5 text-[#765F76] sm:text-sm">
                      {item.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5. AI-POWERED SALES INTELLIGENCE & COACTIVE AI AGENT SHOWCASE */}
      <section
        id="ai-agent"
        className="mx-auto max-w-7xl scroll-mt-20 px-4 pb-14 sm:px-6 sm:pb-16 lg:px-8"
      >
        {/* Top Row: Complete Sales Intelligence Platform + Robot Illustration */}
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[1.08fr_0.9fr_1.1fr] lg:gap-8">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-1 text-xs font-semibold text-[#502D55] shadow-2xs">
              <Sparkles size={12} className="text-[#935073]" />
              AI-Powered Sales Intelligence
            </span>

            <h2 className="mt-4 text-3xl font-extrabold leading-tight tracking-tight text-[#2B1D2B] sm:text-[34px]">
              Your Complete{" "}
              <span className="text-[#935073]">Sales Intelligence</span>{" "}
              Platform
            </h2>

            <p className="mt-3 max-w-md text-sm leading-6 text-[#765F76]">
              From lead management to sales prediction, SalesGenie brings all
              your sales intelligence tools together in one powerful platform.
            </p>

            <button
              type="button"
              onClick={() => scrollToSection("features")}
              className="mt-6 inline-flex min-h-[40px] items-center gap-2 rounded-full bg-[#502D55] px-6 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#935073]"
            >
              <span>Explore Features</span>
              <ArrowRight size={15} />
            </button>
          </div>

          <div className="space-y-4">
            {WHY_BENEFITS.map((benefit) => (
              <div
                key={benefit}
                className="flex items-center gap-3 rounded-xl px-2 py-1"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#502D55] text-white">
                  <Check size={13} strokeWidth={3} />
                </span>
                <span className="text-sm font-semibold text-[#2B1D2B] sm:text-[15px]">
                  {benefit}
                </span>
              </div>
            ))}
          </div>

          <div className="min-w-0">
            <RobotPartnerIllustration />
          </div>
        </div>

        {/* Bottom Interactive Showcase: Coactive AI Agent */}
        <div className="mt-12 overflow-hidden rounded-3xl border border-[#E9DCD5] bg-[#FFFCF7] shadow-[0_18px_46px_-20px_rgba(80,45,85,0.26)]">
          <div className="grid grid-cols-1 lg:grid-cols-[0.95fr_1.05fr]">
            <div
              className="flex flex-col justify-between p-6 text-white sm:p-9"
              style={{
                background:
                  "linear-gradient(145deg, #47224E 0%, #502D55 55%, #935073 100%)",
              }}
            >
              <div>
                <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold text-[#F6DBC0]">
                  <Bot size={14} />
                  Coactive AI Agent
                </span>
                <h3 className="mt-4 text-2xl font-extrabold leading-tight tracking-tight text-white sm:text-3xl">
                  An Intelligent Sales Advisor That Works Alongside You
                </h3>
                <p className="mt-3 text-sm leading-6 text-[#EADBE7]/90">
                  Ask questions about leads, revenue trends, or recent calls in
                  natural language. Receive proactive alerts grounded only in
                  your authorized workspace—and approve every action before it runs.
                </p>

                <ul className="mt-6 space-y-2.5 text-xs text-[#EADBE7] sm:text-sm">
                  {[
                    "Context-aware answers scoped to your company & account",
                    "Proactive alerts for follow-ups, score shifts & dataset changes",
                    "Explicit user confirmation before modifying any CRM record",
                  ].map((point) => (
                    <li key={point} className="flex items-start gap-2.5">
                      <Check size={15} className="mt-0.5 shrink-0 text-[#F6DBC0]" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-7">
                <button
                  type="button"
                  onClick={onOpenSignIn}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#FFFCF7] px-5 py-2.5 text-xs font-semibold text-[#2B1D2B] shadow-xs transition hover:bg-[#F6DBC0] sm:text-sm"
                >
                  <span>Experience Coactive AI</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between bg-[#F8F4E9]/55 p-6 sm:p-8">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#502D55]">
                    Interactive Agent Preview
                  </span>
                  <span className="rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 py-0.5 text-[11px] font-medium text-[#765F76]">
                    Human-in-the-loop safety
                  </span>
                </div>

                {/* Scenario selector pills */}
                <div
                  role="tablist"
                  aria-label="Coactive AI sample workflows"
                  className="mt-4 flex flex-wrap gap-2"
                >
                  {AGENT_SCENARIOS.map((scenario) => {
                    const active = scenario.id === selectedScenario.id;
                    return (
                      <button
                        key={scenario.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setActiveAgentScenario(scenario.id)}
                        className={`min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                          active
                            ? "bg-[#502D55] text-white shadow-xs"
                            : "border border-[#E9DCD5] bg-[#FFFCF7] text-[#765F76] hover:border-[#935073] hover:text-[#502D55]"
                        }`}
                      >
                        {scenario.label}
                      </button>
                    );
                  })}
                </div>

                {/* Simulated Conversation Card */}
                <div className="mt-5 space-y-3 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-4 shadow-2xs sm:p-5">
                  <div className="flex justify-end">
                    <div className="max-w-[88%] rounded-2xl rounded-br-sm bg-[#502D55] px-4 py-2.5 text-xs font-medium text-white sm:text-sm">
                      {selectedScenario.prompt}
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EADBE7] text-[#502D55]">
                      <Sparkles size={14} />
                    </span>
                    <div className="min-w-0 flex-1 space-y-2.5">
                      <p className="rounded-2xl rounded-tl-sm border border-[#E9DCD5] bg-[#F8F4E9]/70 px-4 py-3 text-xs leading-5 text-[#2B1D2B] sm:text-sm">
                        {selectedScenario.response}
                      </p>

                      <div className="rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/35 px-3.5 py-2 text-[11px] font-semibold text-[#502D55]">
                        {selectedScenario.insight}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EADBE7] bg-[#EADBE7]/35 px-3.5 py-2.5">
                        <span className="text-[11px] font-medium text-[#2B1D2B]">
                          {selectedScenario.actionLabel}
                        </span>
                        <button
                          type="button"
                          onClick={onOpenSignIn}
                          className="shrink-0 rounded-full bg-[#935073] px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-[#502D55]"
                        >
                          Try in Workspace
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5B. PRODUCT DEMO VIDEO SECTION */}
      <section
        id="demo"
        className="border-y border-[#E9DCD5] bg-[#FFFCF7] py-14 sm:py-16 lg:py-20 scroll-mt-20"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E9DCD5] bg-[#F8F4E9] px-3 py-1 text-xs font-semibold text-[#502D55]">
              <Play size={12} className="fill-current text-[#935073]" />
              Interactive Product Tour
            </span>
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-[#2B1D2B] sm:text-4xl">
              See{" "}
              <span className="text-[#935073]">SalesGenie AI</span> in Action
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#765F76] sm:text-base">
              Watch a 42-second narrated walkthrough of our Smart Dashboard, Lead Management, Lead Intelligence &amp; Scoring, Coactive AI Agent, Conversations, Follow-ups, and Sales Prediction.
            </p>
          </div>

          <div className="mt-8 overflow-hidden rounded-3xl border border-[#E9DCD5] bg-[#FFFCF7] p-2.5 shadow-[0_24px_65px_rgba(80,45,85,0.12)] sm:mt-10 sm:p-4">
            <div className="group relative aspect-video w-full overflow-hidden rounded-2xl border border-[#E9DCD5] bg-gradient-to-br from-[#502D55] via-[#673766] to-[#935073]">
              <img
                src={DEMO_VIDEO_POSTER}
                alt="SalesGenie AI 42-second product demonstration preview"
                className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.015]"
              />
              <div className="absolute inset-0 bg-[#2B1D2B]/30 transition group-hover:bg-[#2B1D2B]/20" />

              {/* Center Play Button */}
              <button
                type="button"
                onClick={() => setDemoModalOpen(true)}
                aria-label="Play SalesGenie product demo video"
                className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center focus:outline-none focus-visible:ring-4 focus-visible:ring-[#F6DBC0]"
              >
                <span className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#F6DBC0]/80 bg-[#502D55]/95 text-[#FFFCF7] shadow-[0_18px_45px_rgba(43,29,43,0.5)] transition duration-200 group-hover:scale-110 group-hover:bg-[#935073] sm:h-20 sm:w-20">
                  <Play size={28} className="ml-1 fill-current sm:h-8 sm:w-8" />
                </span>
                <span className="rounded-full border border-white/25 bg-[#2B1D2B]/80 px-4 py-1.5 text-xs font-semibold text-[#FFFCF7] backdrop-blur-sm sm:text-sm">
                  Play Product Demo
                </span>
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 px-2 py-1 text-xs text-[#765F76]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#502D55] px-2.5 py-0.5 text-[11px] font-semibold text-[#F6DBC0]">
                  <Sparkles size={11} />
                  0:42 • Voiceover &amp; Captions
                </span>
                {DEMO_CHAPTERS.slice(1, 8).map((chapter) => (
                  <span
                    key={chapter.id}
                    className="hidden rounded-full border border-[#E9DCD5] bg-[#F8F4E9] px-2.5 py-0.5 text-[11px] font-medium text-[#502D55] md:inline-block"
                  >
                    {chapter.label.replace(/^\d+\.\s*/, "")}
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setDemoModalOpen(true)}
                className="inline-flex items-center gap-1.5 font-semibold text-[#502D55] transition hover:text-[#935073]"
              >
                <Play size={12} className="fill-current" />
                <span>Open Video Player</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 6. PRICING SECTION */}
      <section
        id="pricing"
        className="mx-auto max-w-7xl scroll-mt-20 px-4 py-12 sm:px-6 sm:py-16 lg:px-8"
      >
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-1 text-xs font-semibold text-[#502D55]">
            Transparent Pricing
          </span>
          <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-[#2B1D2B] sm:text-4xl">
            Plans That Grow With Your{" "}
            <span className="text-[#935073]">Pipeline</span>
          </h2>
          <p className="mt-3 text-sm leading-6 text-[#765F76]">
            Start free in your workspace or scale with full ML forecasting and
            Coactive AI capabilities.
          </p>

          <div className="mt-6 inline-flex items-center gap-1 rounded-full border border-[#E9DCD5] bg-[#FFFCF7] p-1">
            <button
              type="button"
              onClick={() => setAnnualBilling(false)}
              className={`min-h-[34px] rounded-full px-4 py-1 text-xs font-semibold transition ${
                !annualBilling
                  ? "bg-[#502D55] text-white"
                  : "text-[#765F76] hover:text-[#502D55]"
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setAnnualBilling(true)}
              className={`min-h-[34px] rounded-full px-4 py-1 text-xs font-semibold transition ${
                annualBilling
                  ? "bg-[#502D55] text-white"
                  : "text-[#765F76] hover:text-[#502D55]"
              }`}
            >
              Annual (Save 20%)
            </button>
          </div>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-5 lg:grid-cols-3">
          {PRICING_TIERS.map((tier) => {
            const shownPrice = annualBilling
              ? tier.annualPrice
              : tier.monthlyPrice;
            return (
              <section
                key={tier.name}
                className={`flex h-full flex-col justify-between rounded-3xl border p-6 sm:p-7 ${
                  tier.highlighted
                    ? "border-[#502D55] bg-[#502D55] text-white shadow-[0_20px_48px_-16px_rgba(80,45,85,0.45)]"
                    : "border-[#E9DCD5] bg-[#FFFCF7] text-[#2B1D2B] shadow-[0_8px_24px_-14px_rgba(80,45,85,0.16)]"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-bold">{tier.name}</h3>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        tier.highlighted
                          ? "bg-[#F6DBC0] text-[#502D55]"
                          : "bg-[#EADBE7] text-[#502D55]"
                      }`}
                    >
                      {tier.badge}
                    </span>
                  </div>

                  <div className="mt-5 flex items-baseline gap-1">
                    <span className="text-4xl font-extrabold tracking-tight">
                      {shownPrice}
                    </span>
                    {tier.period && (
                      <span
                        className={`text-xs font-medium ${
                          tier.highlighted ? "text-[#EADBE7]" : "text-[#765F76]"
                        }`}
                      >
                        {tier.period}
                      </span>
                    )}
                  </div>

                  <p
                    className={`mt-3 text-sm leading-6 ${
                      tier.highlighted ? "text-[#EADBE7]/90" : "text-[#765F76]"
                    }`}
                  >
                    {tier.description}
                  </p>

                  <ul className="mt-6 space-y-2.5 text-sm">
                    {tier.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5">
                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                            tier.highlighted
                              ? "bg-white/15 text-[#F6DBC0]"
                              : "bg-[#EADBE7] text-[#502D55]"
                          }`}
                        >
                          <Check size={12} strokeWidth={3} />
                        </span>
                        <span
                          className={
                            tier.highlighted ? "text-white/95" : "text-[#2B1D2B]"
                          }
                        >
                          {feat}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={handleGetStarted}
                  className={`mt-7 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition ${
                    tier.highlighted
                      ? "bg-[#FFFCF7] text-[#502D55] hover:bg-[#F6DBC0]"
                      : "bg-[#502D55] text-white hover:bg-[#935073]"
                  }`}
                >
                  <span>{tier.cta}</span>
                  <ArrowRight size={15} />
                </button>
              </section>
            );
          })}
        </div>
      </section>

      {/* 7. FAQ ACCORDION */}
      <section
        id="faq"
        className="mx-auto max-w-4xl scroll-mt-20 px-4 py-12 sm:px-6 sm:py-14 lg:px-8"
      >
        <div className="text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-1 text-xs font-semibold text-[#502D55]">
            FAQ
          </span>
          <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-[#2B1D2B] sm:text-3xl">
            Frequently Asked Questions
          </h2>
          <p className="mt-2 text-sm text-[#765F76]">
            Answers about SalesGenie workflows, AI intelligence, and data support.
          </p>
        </div>

        <div className="mt-8 space-y-3">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openFaqIndex === idx;
            return (
              <div
                key={item.question}
                className="overflow-hidden rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] shadow-[0_4px_16px_-12px_rgba(80,45,85,0.14)]"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-[#F8F4E9]/60"
                >
                  <span className="text-sm font-semibold text-[#2B1D2B] sm:text-base">
                    {item.question}
                  </span>
                  <ChevronDown
                    size={18}
                    className={`shrink-0 text-[#502D55] transition-transform duration-200 ${
                      isOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="border-t border-[#E9DCD5]/75 px-5 py-4 text-xs leading-6 text-[#765F76] sm:text-sm">
                    {item.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 8. CALL-TO-ACTION BANNER */}
      <section className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
        <div
          className="flex flex-col items-center justify-between gap-6 rounded-[28px] px-6 py-7 text-center text-white shadow-[0_16px_38px_-14px_rgba(80,45,85,0.45)] sm:flex-row sm:px-10 sm:text-left"
          style={{
            background:
              "linear-gradient(100deg, #502D55 0%, #6B366B 55%, #935073 100%)",
          }}
        >
          <div className="flex flex-col items-center gap-4 sm:flex-row">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-[#F6DBC0]">
              <Sparkles size={22} />
            </span>
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                Ready to Transform Your Sales Strategy?
              </h2>
              <p className="mt-1 text-xs text-[#EADBE7] sm:text-sm">
                Join modern revenue teams using SalesGenie AI for sharper pipeline decisions.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGetStarted}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full bg-[#FFFCF7] px-6 py-3 text-sm font-semibold text-[#2B1D2B] shadow-sm transition hover:bg-[#F6DBC0]"
          >
            <span>Get Started Free</span>
            <ArrowRight size={15} />
          </button>
        </div>
      </section>

      {/* 9. PROFESSIONAL FOOTER */}
      <footer
        id="contact"
        className="border-t border-[#E9DCD5] bg-[#FFFCF7]/80 py-9"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col items-center justify-between gap-6 border-b border-[#E9DCD5]/80 pb-6 lg:flex-row">
            <div className="flex flex-col items-center gap-2 text-center sm:flex-row sm:text-left">
              <span className="flex items-center gap-2">
                <SalesGenieBolt size={22} />
                <span className="text-base font-extrabold text-[#2B1D2B]">
                  SalesGenie
                </span>
              </span>
              <span className="text-xs text-[#765F76]">
                Smarter Sales. Stronger Growth.
              </span>
            </div>

            <nav aria-label="Footer navigation" className="flex flex-wrap items-center justify-center gap-5 text-xs font-semibold text-[#765F76]">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.id}
                  href={`#${link.id}`}
                  onClick={(event) => {
                    event.preventDefault();
                    scrollToSection(link.id);
                  }}
                  className="transition hover:text-[#502D55]"
                >
                  {link.label}
                </a>
              ))}
            </nav>

            <div className="flex flex-wrap items-center justify-center gap-4 text-xs font-medium text-[#765F76]">
              <button
                type="button"
                onClick={() => setInfoModal("privacy")}
                className="transition hover:text-[#502D55]"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => setInfoModal("terms")}
                className="transition hover:text-[#502D55]"
              >
                Terms of Service
              </button>
              <button
                type="button"
                onClick={() => setInfoModal("support")}
                className="transition hover:text-[#502D55]"
              >
                Support
              </button>
            </div>
          </div>

          <div className="mt-6 flex flex-col items-center justify-between gap-4 text-xs sm:flex-row">
            <span className="text-[#765F76]">
              © 2026 SalesGenie. All rights reserved.
            </span>

            <div className="flex items-center gap-2.5">
              <a
                href="#contact"
                aria-label="LinkedIn"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E9DCD5] bg-[#FFFCF7] text-[#765F76] transition hover:border-[#935073] hover:text-[#502D55]"
              >
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
                  <path d="M6.94 8.5H3.56V19.5H6.94V8.5ZM5.25 3.5C4.14 3.5 3.25 4.39 3.25 5.5C3.25 6.6 4.14 7.5 5.25 7.5C6.35 7.5 7.25 6.6 7.25 5.5C7.25 4.39 6.35 3.5 5.25 3.5ZM20.44 13.02C20.44 9.88 18.76 8.22 16.16 8.22C14.37 8.22 13.48 9.2 13.02 9.93V8.5H9.65C9.7 9.48 9.65 19.5 9.65 19.5H13.02V13.36C13.02 13.02 13.05 12.69 13.15 12.45C13.42 11.78 14.03 11.09 15.07 11.09C16.41 11.09 17.06 12.11 17.06 13.6V19.5H20.44V13.02Z" />
                </svg>
              </a>
              <a
                href="#contact"
                aria-label="GitHub"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E9DCD5] bg-[#FFFCF7] text-[#765F76] transition hover:border-[#935073] hover:text-[#502D55]"
              >
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
                  <path d="M12 2C6.48 2 2 6.59 2 12.25C2 16.78 4.87 20.61 8.84 21.97C9.34 22.06 9.52 21.75 9.52 21.48C9.52 21.24 9.51 20.44 9.51 19.59C7 20.06 6.35 18.96 6.15 18.38C6.04 18.09 5.55 17.2 5.12 16.96C4.77 16.77 4.27 16.3 5.11 16.29C5.9 16.28 6.46 17.03 6.65 17.34C7.55 18.89 8.99 18.45 9.56 18.18C9.65 17.52 9.91 17.07 10.2 16.81C7.98 16.55 5.65 15.67 5.65 11.75C5.65 10.64 6.04 9.72 6.68 9.01C6.58 8.75 6.23 7.7 6.78 6.28C6.78 6.28 7.62 6.01 9.53 7.33C10.33 7.1 11.18 6.99 12.03 6.99C12.88 6.99 13.73 7.1 14.53 7.33C16.44 6 17.28 6.28 17.28 6.28C17.83 7.7 17.48 8.75 17.38 9.01C18.02 9.72 18.41 10.63 18.41 11.75C18.41 15.68 16.07 16.55 13.84 16.81C14.21 17.13 14.53 17.75 14.53 18.72C14.53 20.1 14.52 21.14 14.52 21.48C14.52 21.75 14.7 22.07 15.2 21.97C19.16 20.61 22 16.77 22 12.25C22 6.59 17.52 2 12 2Z" />
                </svg>
              </a>
              <a
                href="#contact"
                aria-label="YouTube"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E9DCD5] bg-[#FFFCF7] text-[#765F76] transition hover:border-[#935073] hover:text-[#502D55]"
              >
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
                  <path d="M21.58 7.19C21.35 6.33 20.67 5.65 19.81 5.42C18.25 5 12 5 12 5C12 5 5.75 5 4.19 5.42C3.33 5.65 2.65 6.33 2.42 7.19C2 8.75 2 12 2 12C2 12 2 15.25 2.42 16.81C2.65 17.67 3.33 18.35 4.19 18.58C5.75 19 12 19 12 19C12 19 18.25 19 19.81 18.58C20.67 18.35 21.35 17.67 21.58 16.81C22 15.25 22 12 22 12C22 12 22 8.75 21.58 7.19ZM10 15V9L15.2 12L10 15Z" />
                </svg>
              </a>
              <a
                href="#contact"
                aria-label="X"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E9DCD5] bg-[#FFFCF7] text-[#765F76] transition hover:border-[#935073] hover:text-[#502D55]"
              >
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
                  <path d="M18.244 2.25H21.552L14.325 10.51L22.827 21.75H16.17L10.956 14.933L4.99 21.75H1.68L9.41 12.915L1.254 2.25H8.08L12.793 8.481L18.244 2.25ZM17.083 19.77H18.916L7.084 4.126H5.117L17.083 19.77Z" />
                </svg>
              </a>
            </div>
          </div>
        </div>
      </footer>

      {/* Interactive Product Demo Video Modal */}
      <DemoVideoModal
        open={demoModalOpen}
        onClose={() => setDemoModalOpen(false)}
        onOpenSignIn={onOpenSignIn}
        onOpenRegister={handleGetStarted}
        onQuickJump={isEntered && onOpenWorkspace ? handleDemoJump : undefined}
      />

      {/* Footer Info Modal (Privacy / Terms / Support) */}
      {infoModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2B1D2B]/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setInfoModal(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E9DCD5] pb-3">
              <h3 className="text-base font-bold text-[#2B1D2B]">
                {infoModal === "privacy"
                  ? "Privacy Policy"
                  : infoModal === "terms"
                    ? "Terms of Service"
                    : "Support"}
              </h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setInfoModal(null)}
                className="rounded-lg p-1 text-[#765F76] hover:bg-[#F0E5ED]"
              >
                <X size={16} />
              </button>
            </div>
            <p className="mt-3 text-xs leading-5 text-[#765F76]">
              {infoModal === "privacy"
                ? "SalesGenie processes uploaded sales datasets, CRM leads, and conversation transcripts strictly within your configured FastAPI and PostgreSQL workspace."
                : infoModal === "terms"
                  ? "SalesGenie analytics, AI insights, and ML revenue projections are decision-support tools designed to assist sales intelligence workflows."
                  : "Need help importing datasets or configuring HubSpot & Gemini keys? Open your SalesGenie workspace to review integration status and documentation."}
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
