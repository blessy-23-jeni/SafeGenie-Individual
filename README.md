# SalesGenie AI

![FastAPI](https://img.shields.io/badge/Backend-FastAPI%20%7C%20Python%203.11%2B-502D55?style=flat-square)
![React](https://img.shields.io/badge/Frontend-React%2019%20%7C%20TypeScript%20%7C%20Vite%208-935073?style=flat-square)
![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL%20%7C%20SQLAlchemy%202.0-2B1D2B?style=flat-square)
![TailwindCSS](https://img.shields.io/badge/UI-Tailwind%20CSS%204-502D55?style=flat-square)
![GeminiAI](https://img.shields.io/badge/AI-Google%20Gemini%20SDK-935073?style=flat-square)

**SalesGenie AI** is a full-stack, multi-tenant **AI Sales Assistant & Lead Intelligence Platform** built with **FastAPI**, **React + TypeScript**, **PostgreSQL**, **Google Gemini**, **HubSpot CRM synchronization**, and **Ridge Time-Series Regression forecasting**.

---

## Table of Contents

- [Project Overview](#project-overview)
- [Problem Statement](#problem-statement)
- [Project Objectives](#project-objectives)
- [Key Features](#key-features)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [Project Folder Structure](#project-folder-structure)
- [Installation and Setup Instructions](#installation-and-setup-instructions)
- [Environment Variable Configuration](#environment-variable-configuration)
- [Database Configuration](#database-configuration)
- [How to Run Frontend](#how-to-run-frontend)
- [How to Run Backend](#how-to-run-backend)
- [API Documentation / Swagger](#api-documentation--swagger)
- [Machine Learning and Sales Prediction](#machine-learning-and-sales-prediction)
- [Team Members and Contributions](#team-members-and-contributions)
- [Future Enhancements](#future-enhancements)
- [License](#license)

---

## Project Overview

SalesGenie AI centralizes prospect management, account and lead intelligence, meeting/conversation analysis, follow-up scheduling, AI email outreach, HubSpot synchronization, and dataset-based sales forecasting inside one user-isolated workspace.

Key architectural pillars verified in the codebase include:

- **User-Isolated Multi-Tenant Workspace**: Every domain record (`companies`, `leads`, `conversations`, `follow_ups`, `ai_artifacts`, `notifications`, `uploaded_sales_datasets`) is scoped per authenticated user via `user_id` foreign keys and strict ownership checks.
- **Interactive SaaS Experience**: Includes a responsive Violet Dusk landing page with an interactive product demo walkthrough modal (`42s` narrated video player with chapter seek, pause/resume, mute, and responsive controls) alongside authenticated workspace modules.
- **AI + Deterministic Intelligence**: Combines Google Gemini structured output (`google-genai`) for intelligence, conversation summarization, sentiment extraction, outreach drafting, and the Coactive AI copilot with transparent deterministic scoring and custom Ridge regression forecasting.

---

## Problem Statement

Modern revenue and sales teams frequently rely on disconnected spreadsheets, fragmented CRM notes, and manual call reviews. This causes:

1. **Scattered Lead & Account Context**: Lead records, company profiles, call notes, and follow-up tasks live across separate tools, slowing response times.
2. **Unstructured Sales Conversations**: Call transcripts, audio/video recordings, and shared documents contain key objections, pain points, sentiment shifts, and action items that are rarely extracted consistently.
3. **Opaque Lead Prioritization**: Teams lack transparent criteria to distinguish high-readiness prospects from incomplete records.
4. **Disconnected Sales Forecasting**: Historical transaction spreadsheets are often analyzed manually instead of producing repeatable time-series forecasts with clear evaluation metrics.

---

## Project Objectives

- Provide a unified, multi-tenant CRM workspace for tracking companies, leads, deal values, pipeline progression (`NEW`, `CONTACTED`, `QUALIFIED`, `PROPOSAL`, `NEGOTIATION`, `CONVERTED`), and team notifications.
- Deliver grounded AI company analysis, lead qualification insights, and personalized outreach drafts using Google Gemini while keeping credentials strictly server-side.
- Automate conversation analysis across pasted transcripts and uploaded multimedia files (audio, video, images, documents), including customer sentiment classification and action-item extraction.
- Offer an interactive **Coactive AI Agent** capable of answering workspace questions and proposing confirmation-gated CRM updates.
- Enable dataset-driven sales analytics and machine-learning revenue/unit/profit forecasting using uploaded CSV and Excel files.

---

## Key Features

- **SaaS Landing Page & Interactive Product Demo**
  - Responsive Violet Dusk landing page featuring feature highlights, workflow overview, AI intelligence showcase, interactive Coactive AI scenario tabs, pricing section, FAQ accordion, and an interactive **Demo Video Modal** (`frontend/public/media/salesgenie-demo.mp4`) with play/pause/resume, timeline scrubbing, mute/unmute, chapter navigation, and fallback handling.
- **Secure Authentication & Password Reset**
  - User registration, login, session persistence (`/api/auth/me`), logout token revocation (`revoked_tokens`), scrypt password hashing, HS256 JWT access tokens, and rate-limited SMTP password reset flow using single-use HMAC-hashed tokens.
- **Smart Dashboard & Sales Pipeline**
  - Live CRM KPIs (`Total Leads`, `Total Companies`, `Qualified Leads`, `Avg. Lead Score`), Milestone KPIs (`Conversion Rate`, `Pipeline Value`, `Avg. Response Time`, `Avg. Sales Cycle`), 5-stage Sales Pipeline visualization, Automated Follow-up Recommendations modal, Lead Score Distribution, Lead Creation Trends, and Company-wise Performance.
- **Lead & Company Management + Bulk Import**
  - Create, search, filter, sort, update, and delete leads; manage companies and deal values; preview and import leads or 11-column company datasets from CSV/Excel (`openpyxl`, `xlrd`) with column mapping and duplicate validation.
- **Lead Intelligence & Transparent Lead Scoring**
  - **Lead Intelligence**: Generates and persists structured company and individual lead analyses in `ai_artifacts` without fabricating external website data.
  - **Lead Scoring**: Computes a deterministic `0–100` heuristic score with factor breakdowns: Role Fit (`30`), Company Context (`25`), Contactability (`15`), CRM Pipeline Status (`15`), and Qualification Context (`15`).
- **Coactive AI Agent Drawer**
  - Workspace-wide slide-out AI copilot answering natural-language queries about leads, companies, conversations, follow-ups, and uploaded sales datasets, with explicit user confirmation required before executing CRM mutations (`/api/ai/agent/confirm-action`).
- **Conversations, Multimedia Attachments & Sentiment Analysis**
  - Analyze manual meeting transcripts or attach files across four categories (`Audio`: MP3, WAV, M4A up to 25 MB; `Video`: MP4, MOV, WebM up to 50 MB; `Images`: JPG, JPEG, PNG, WebP up to 10 MB; `Documents`: PDF, DOCX, TXT up to 10 MB) using `pypdf`, `python-docx`, and Gemini media extraction.
  - Extracts executive summaries, objections, pain points, next-step strategy, tracked action items (`OPEN` / `DONE`), and **Customer Sentiment Analysis** (`Positive`, `Neutral`, `Negative`, plus backward-compatible `Cautious`, confidence score, and transcript-supported evidence quotes) with a Sentiment Analytics dashboard and in-place re-analysis.
- **Smart Follow-up Scheduler**
  - Dedicated `Follow-ups` workspace with Queue & Calendar views, status-aware timing suggestions (`/api/follow-ups/suggestions/{lead_id}`), priority filters, reschedule/complete/cancel actions, and overdue tracking.
- **AI Outreach**
  - Generates personalized sales outreach emails grounded in saved lead and company records with draft history persistence.
- **HubSpot CRM Integration**
  - Connection & scope check (`/api/hubspot/status`), pull sync for companies and contacts (`/api/hubspot/sync/pull`), engagement pull sync (`/api/hubspot/engagements/pull`), and outbound contact sync with company association during lead creation.
- **Dataset Analytics & ML Sales Prediction**
  - Upload `.csv`, `.xlsx`, or `.xls` sales transaction datasets with preview & schema validation; inspect revenue, profit, AOV, product/category/region/salesperson charts and heatmaps; and run multi-month ML forecasts.

---

## Technology Stack

| Layer | Technologies Used |
| --- | --- |
| **Frontend** | React `19.3`, TypeScript `~6.0`, Vite `8.3`, Tailwind CSS `4.3`, `lucide-react` |
| **Backend API** | Python `3.11+`, FastAPI, Uvicorn, Pydantic v2, `email-validator`, `python-multipart` |
| **Database & ORM** | PostgreSQL (`salesgenie_saas_db`), SQLAlchemy `2.0+`, `psycopg2-binary` |
| **AI & Media Processing** | Google Gemini SDK (`google-genai`, default model `gemini-3.1-flash-lite` with fallback models), `pypdf`, `python-docx` |
| **Spreadsheet & Data Parsing** | Python `csv`, `openpyxl` (`.xlsx`), `xlrd` (`.xls`) |
| **ML Forecasting** | Custom pure-Python Ridge Time-Series Regression (`backend/app/services/sales_analytics.py`) |
| **Integrations & Email** | HubSpot CRM APIs (`requests`), SMTP (`smtplib` with STARTTLS / SSL) |
| **Code Quality & Testing** | ESLint `10`, TypeScript compiler (`tsc -b`), Python `unittest` (`17` backend test modules) |

---

## System Architecture

```text
+-------------------------------------------------------------------------+
|                    React 19 + TypeScript + Vite Client                  |
|  LandingPage | AuthPages | AppShell (8 Modules) | CoactiveAgentDrawer   |
+------------------------------------+------------------------------------+
                                     | HTTPS / REST JSON + Bearer JWT
                                     v
+-------------------------------------------------------------------------+
|                         FastAPI Backend Server                          |
|  Routers: auth, leads, companies, dashboard, ai, agent, conversations,  |
|           follow_ups, hubspot, notifications, sales                     |
+---------+------------------+-------------------+------------------------+
          |                  |                   |
          v                  v                   v
+------------------+ +---------------+ +----------------------------------+
| PostgreSQL DB    | | Domain Svcs   | | External Services & Storage      |
| (SQLAlchemy 2.0) | | - LeadScoring | | - Google Gemini API (AI / Media) |
| 12 Relational    | | - Ridge ML    | | - HubSpot CRM API (Contacts /    |
| User-Scoped      | | - CSV/Excel   | |   Companies / Engagements)       |
| Tables           | |   Parsers     | | - SMTP Server (Password Reset)   |
+------------------+ +---------------+ | - Local Attachment Storage       |
                                       +----------------------------------+
```

1. **Client Layer (`frontend/`)**: Single-page React application styled with the **Violet Dusk** theme (`#502D55`, `#935073`, `#F6DBC0`, `#F8F4E9`) and `AuroraBackground`, communicating with the backend via service wrappers (`src/services/*.ts`) using the shared `apiRequest<T>()` helper and stored JWT tokens.
2. **API & Security Layer (`backend/app/routers/`, `backend/app/core/`)**: FastAPI validates payloads via Pydantic schemas, enforces Bearer JWT authentication and token revocation checks, applies rate limiting (`rate_limit.py`) on password reset routes, and enforces user ownership (`user_id`) on every query.
3. **Service & Persistence Layer (`backend/app/services/`, `backend/app/models/`)**: Encapsulates HubSpot synchronization, Gemini AI structured generation, conversation media text extraction, deterministic scoring, Ridge regression forecasting, email delivery, and SQLAlchemy ORM persistence.

---

## Project Folder Structure

```text
SALES_GENIE_PROJECT/
├── .gitignore
├── backend/
│   ├── .env.example                    # Backend environment variable template
│   ├── README.md                       # Backend technical notes
│   ├── main.py                         # FastAPI app initialization, CORS & routers
│   ├── requirements.txt                # Python package dependencies
│   ├── app/
│   │   ├── core/
│   │   │   ├── rate_limit.py           # In-memory rate limiter for auth endpoints
│   │   │   └── security.py             # scrypt hashing, JWT creation/revocation
│   │   ├── database/
│   │   │   ├── connection.py           # PostgreSQL SQLAlchemy engine & session
│   │   │   └── migrations.py           # Additive startup schema migrations
│   │   ├── models/                     # SQLAlchemy ORM models (12 tables)
│   │   ├── routers/                    # FastAPI route handlers (11 modules)
│   │   ├── schemas/                    # Pydantic request/response contracts
│   │   └── services/                   # Gemini, HubSpot, ML, scoring, media, email
│   ├── datasets/                       # Sample CRM & transaction CSV datasets
│   └── tests/                          # Backend unit/API tests (17 test files)
└── frontend/
    ├── .gitignore
    ├── README.md
    ├── eslint.config.js
    ├── index.html
    ├── package.json
    ├── package-lock.json
    ├── tsconfig.json
    ├── tsconfig.app.json
    ├── tsconfig.node.json
    ├── vite.config.ts
    ├── public/
    │   ├── favicon.svg
    │   ├── icons.svg
    │   └── media/
    │       ├── salesgenie-demo-poster.png
    │       └── salesgenie-demo.mp4
    └── src/
        ├── App.tsx
        ├── AppShell.tsx                # Authenticated workspace shell & navigation
        ├── index.css                   # Theme styling & Floating Aurora animations
        ├── components/                 # Page, modal UI & AuroraBackground components
        └── services/                   # Typed frontend API service clients
```

---

## Installation and Setup Instructions

### Prerequisites

- **Python** `3.11+`
- **Node.js** `18+` and **npm**
- **PostgreSQL** `14+` running locally (or reachable via configured host/port)
- Optional keys for full integrations: Google Gemini API key, HubSpot Private App token, and SMTP credentials

### 1. Clone the Repository

```bash
git clone https://github.com/JENITTABLESSY23/SafeGenie.git
cd SafeGenie
```

### 2. Backend Setup

```bash
cd backend
python -m venv venv
```

Activate the virtual environment:

- **Windows (PowerShell)**:
  ```powershell
  .\venv\Scripts\Activate.ps1
  ```
- **macOS / Linux**:
  ```bash
  source venv/bin/activate
  ```

Install Python dependencies:

```bash
pip install -r requirements.txt
```

### 3. Frontend Setup

```bash
cd ../frontend
npm install
```

---

## Environment Variable Configuration

> **Security Note:** Never commit `.env` files, real API keys, JWT secrets, database passwords, or SMTP credentials to source control. Use `backend/.env` and `frontend/.env` locally only.

### Backend (`backend/.env`)

Copy the provided template [`backend/.env.example`](backend/.env.example) to `backend/.env` and fill in your local values:

```bash
cp backend/.env.example backend/.env
```

| Variable | Description | Example / Placeholder |
| --- | --- | --- |
| `DB_HOST` | PostgreSQL hostname | `localhost` |
| `DB_PORT` | PostgreSQL port | `5432` |
| `DB_NAME` | Target PostgreSQL database name | `salesgenie_saas_db` |
| `DB_USER` | PostgreSQL username | `postgres` |
| `DB_PASSWORD` | PostgreSQL user password | `replace_with_db_password` |
| `JWT_SECRET_KEY` | Signing secret for HS256 JWTs (`>= 16` chars, `32+` recommended) | `replace_with_at_least_32_char_random_secret` |
| `JWT_EXPIRE_MINUTES` | Access token lifetime in minutes | `1440` |
| `FRONTEND_APP_URL` | Frontend origin used in password reset links | `http://localhost:5173` |
| `PASSWORD_RESET_EXPIRE_MINUTES` | Password reset token expiry window | `15` |
| `FORGOT_PASSWORD_RATE_LIMIT_MAX` | Max forgot-password attempts per window | `5` |
| `FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS` | Rate limit window in seconds | `900` |
| `RESET_PASSWORD_RATE_LIMIT_MAX` | Max reset-password attempts per window | `10` |
| `RESET_PASSWORD_RATE_LIMIT_WINDOW_SECONDS` | Rate limit window in seconds | `900` |
| `SMTP_HOST` | Outbound SMTP server | `smtp.gmail.com` |
| `SMTP_PORT` | SMTP port (`587` STARTTLS / `465` SSL) | `587` |
| `SMTP_USERNAME` | Central sender SMTP account email | `replace_with_gmail_address` |
| `SMTP_PASSWORD` | SMTP app password | `replace_with_gmail_app_password` |
| `SMTP_FROM_EMAIL` | Sender email header | `replace_with_gmail_address` |
| `SMTP_FROM_NAME` | Sender display name | `SalesGenie AI` |
| `SMTP_USE_TLS` | Enable STARTTLS | `true` |
| `SMTP_USE_SSL` | Enable implicit SSL | `false` |
| `SMTP_TIMEOUT_SECONDS` | SMTP connection timeout | `15` |
| `GEMINI_API_KEY` | Google Gemini API key (required for AI features) | `replace_with_gemini_api_key` |
| `GEMINI_MODEL` | Primary Gemini model identifier | `gemini-3.1-flash-lite` |
| `HUBSPOT_ACCESS_TOKEN` | Optional HubSpot Private App token | `replace_with_hubspot_token` |

### Frontend (`frontend/.env`)

Create `frontend/.env` pointing to your running FastAPI backend URL:

```env
VITE_API_URL=http://127.0.0.1:8000
```

---

## Database Configuration

SalesGenie uses **PostgreSQL** (`postgresql+psycopg2`) configured in `backend/app/database/connection.py`.

1. Create the PostgreSQL database (for example, `salesgenie_saas_db`):
   ```sql
   CREATE DATABASE salesgenie_saas_db;
   ```
2. Ensure `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` in `backend/.env` match your PostgreSQL instance.
3. On FastAPI startup (`backend/main.py`), SQLAlchemy automatically runs:
   - `Base.metadata.create_all(bind=engine)`
   - `migrate_additive_columns(engine)` (safe additive schema updates that preserve existing records)
4. Managed tables (`12`):
   - `users`, `revoked_tokens`, `password_reset_tokens`
   - `companies`, `leads`
   - `conversations`, `action_items`, `conversation_attachments`
   - `follow_ups`, `ai_artifacts`, `notifications`, `uploaded_sales_datasets`

Verify database connectivity once the backend is running via `GET http://127.0.0.1:8000/db-health`.

---

## How to Run Frontend

From `frontend/`:

```bash
npm run dev
```

Additional frontend scripts defined in `frontend/package.json`:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite development server (default `http://localhost:5173`) |
| `npm run build` | Type-check (`tsc -b`) and build production bundle to `frontend/dist` |
| `npm run lint` | Run ESLint across the TypeScript/React source |
| `npm run preview` | Preview the built production bundle locally (`http://localhost:4173`) |

---

## How to Run Backend

From `backend/` (with virtual environment active):

```bash
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

On Windows PowerShell without activating first:

```powershell
.\venv\Scripts\python.exe -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

### Run Backend Tests

From `backend/`:

```bash
python -m unittest discover -s tests
```

*(Note: Backend tests use isolated test fixtures and mock external Gemini, HubSpot, and SMTP calls so no external credentials are consumed.)*

---

## API Documentation / Swagger

FastAPI automatically serves interactive API documentation when the backend is running:

- **Swagger UI**: `http://127.0.0.1:8000/docs`
- **ReDoc**: `http://127.0.0.1:8000/redoc`
- **OpenAPI JSON**: `http://127.0.0.1:8000/openapi.json`

### Implemented Endpoint Groups

| Group | Prefix | Key Endpoints |
| --- | --- | --- |
| **System Health** | `/` | `GET /`, `GET /health`, `GET /db-health` |
| **Authentication** | `/api/auth` | `POST /register`, `POST /login`, `GET /me`, `POST /logout`, `POST /forgot-password`, `POST /reset-password` |
| **Leads** | `/api/leads` | `GET /`, `POST /`, `GET /{lead_id}`, `PATCH /{lead_id}`, `DELETE /{lead_id}`, `POST /bulk-import/preview`, `POST /bulk-import` |
| **Companies** | `/api/companies` | `GET /`, `POST /`, `GET /{company_id}`, `PATCH /{company_id}`, `GET /{company_id}/leads`, `POST /bulk-import/preview`, `POST /bulk-import` |
| **Dashboard** | `/api/dashboard` | `GET /` |
| **AI Intelligence** | `/api/ai` | `GET /summary`, `POST /companies/{company_id}/analyze`, `POST /leads/{lead_id}/insights`, `GET /leads/{lead_id}/insights`, `POST /leads/{lead_id}/score`, `POST /leads/{lead_id}/recommendations`, `POST /outreach/emails`, `GET /outreach/emails`, `PATCH /outreach/emails/{draft_id}` |
| **Coactive AI Agent** | `/api/ai/agent` | `GET /proactive-brief`, `POST /chat`, `POST /confirm-action` |
| **Conversations** | `/api/conversations` | `GET /`, `POST /analyze`, `GET /{conversation_id}`, `POST /{conversation_id}/analyze`, `PATCH /action-items/{item_id}`, `POST /attachments`, `POST /attachments/{attachment_id}/retry`, `GET /attachments/{attachment_id}/download`, `DELETE /attachments/{attachment_id}`, `GET /sentiment-analytics` |
| **Follow-ups** | `/api/follow-ups` | `GET /`, `POST /`, `GET /suggestions/{lead_id}`, `GET /lead/{lead_id}`, `PATCH /{followup_id}`, `DELETE /{followup_id}` |
| **HubSpot** | `/api/hubspot` | `GET /status`, `POST /sync/pull`, `POST /engagements/pull` |
| **Notifications** | `/api/notifications` | `GET /`, `PATCH /{notification_id}/read`, `POST /read-all` |
| **Sales & ML** | `/api/sales` | `POST /upload/preview`, `POST /upload`, `DELETE /uploaded`, `GET /dashboard`, `POST /predict`, `GET /forecast` |

---

## Machine Learning and Sales Prediction

Implemented in [`backend/app/services/sales_analytics.py`](backend/app/services/sales_analytics.py) and exposed via `/api/sales`:

- **Dataset Ingestion & Validation**: Supports `.csv`, `.xlsx`, and `.xls` uploads (up to `10 MB`, `10,000` rows, `200` columns; XML zip-bomb guard `25 MB` uncompressed `.xlsx`). Flexible column alias matching detects `sale_date`, `revenue`/`total_amount`, `units_sold`, `cost`, `profit`, `product_name`, `product_category`, `salesperson`, and `region`.
- **Forecasting Algorithm**: **Ridge Time-Series Regression (L2-Regularized OLS)** solved cleanly in pure Python with z-score feature standardization and regularization parameter `alpha = 1.0`.
- **Minimum Data Requirement**: Requires at least **`6` monthly periods** (`MIN_MONTHS_FOR_PREDICTION = 6`) for lag/rolling feature construction and holdout evaluation.
- **Engineered Monthly Features (`5`)**:
  - `time_index`: Sequential chronological month index
  - `season_sin` / `season_cos`: Annual Fourier seasonality encoding $\sin(2\pi m / 12)$ and $\cos(2\pi m / 12)$
  - `lag_1`: Previous month target value
  - `rolling_3`: 3-month rolling average
- **Holdout Evaluation & Metrics**:
  - Uses a chronological train/test split (`test_count = max(2, min(6, round(n_samples * 0.25)))` when `n_samples >= 8`, otherwise `1`).
  - Evaluates **Units Sold**, **Revenue**, and **Profit** (when cost/profit columns are present) with **MAE**, **RMSE**, **MAPE (%)**, **$R^2$**, and **Baseline MAE** (mean predictor comparison), plus exposed feature importance weights.
- **Iterative Multi-Month Forecasting**:
  - Refits on the full historical series and iteratively projects **`1` to `12` months** (`horizon_months`, default `6`) with optional filtering by `product_name`, `product_category`, or `region`.
  - Computes **95% prediction intervals** (`lower` / `upper` bounds) using horizon-scaled residual spread:
    $$\text{margin}_s = 1.96 \times \sigma_{\text{residual}} \times \sqrt{1 + 0.08s}$$

---

## Team Members and Contributions

| Member / Handle | Focus Area |
| --- | --- |
| **JENITTABLESSY23** *(Repository Owner)* | Project Architecture, Full-Stack Development, AI & CRM Integrations, UI/UX & Deployment Readiness |
| *Team Contributors* | *Add additional team member names, roles, and module ownership here as needed.* |

---

## Future Enhancements

- Introduce versioned database migrations (e.g., **Alembic**) for enterprise production deployments alongside existing additive startup migrations.
- Add background task queues for asynchronous transcription/OCR on large audio and video conversation uploads.
- Support direct outbound email sending and open/reply webhook tracking from the **AI Outreach** module (beyond draft generation and HubSpot sync).
- Add automated GitHub Actions CI workflows to run backend `unittest` suites and frontend `tsc`/`vite build`/`eslint` checks on pull requests.

---

## License

## License

This project is licensed under the **MIT License**.

You are free to use, modify, distribute, and reuse this software in accordance with the terms of the MIT License.

See the [LICENSE](LICENSE) file for details.
