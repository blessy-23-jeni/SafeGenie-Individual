export interface DemoChapter {
  id: string;
  label: string;
  startSec: number;
  summary: string;
}

export const DEMO_VIDEO_SRC = "/media/salesgenie-demo.mp4";
export const DEMO_VIDEO_POSTER = "/media/salesgenie-demo-poster.png";

export const DEMO_CHAPTERS: DemoChapter[] = [
  {
    id: "intro",
    label: "1. Introduction",
    startSec: 0,
    summary: "SalesGenie AI platform overview",
  },
  {
    id: "dashboard",
    label: "2. Dashboard",
    startSec: 4.5,
    summary: "Real-time KPIs & sales performance",
  },
  {
    id: "leads",
    label: "3. Leads",
    startSec: 9.5,
    summary: "Lead tracking & pipeline management",
  },
  {
    id: "intelligence",
    label: "4. Intelligence & Scoring",
    startSec: 14.2,
    summary: "Account insights & lead prioritization",
  },
  {
    id: "coactive",
    label: "5. Coactive AI",
    startSec: 18.8,
    summary: "AI copilot recommendations & guided actions",
  },
  {
    id: "conversations",
    label: "6. Conversations",
    startSec: 23.6,
    summary: "Summaries, action items & sentiment",
  },
  {
    id: "followups",
    label: "7. Follow-ups",
    startSec: 28.4,
    summary: "Smart follow-up scheduling & reminders",
  },
  {
    id: "prediction",
    label: "8. Prediction",
    startSec: 32.6,
    summary: "ML-powered revenue forecasting",
  },
  {
    id: "closing",
    label: "9. Overview",
    startSec: 37.2,
    summary: "One Platform. Smarter Sales.",
  },
];
