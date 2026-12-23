# SalesGenie AI backend

The FastAPI backend uses the existing PostgreSQL connection configuration in
`backend/.env`. Keep database credentials and `GEMINI_API_KEY` in that backend
environment only; the frontend receives neither secret.

## Run locally

From `backend/`, activate the existing Python environment and run:

```powershell
.\venv\Scripts\python.exe -m uvicorn main:app --reload
```

The app's additive startup migration creates new tables, adds nullable company
foreign-key columns to existing lead/artifact tables when absent, and links
legacy leads to company profiles by their existing `company_name`. It does not
delete or replace records. Back up the database before deploying schema
changes in a production environment.

## Connected data

- `Company` records hold the 11-column company dataset profile, including
  industry, primary contact, email, phone, employee count, technologies, and
  status. Its primary contact is associated with a lead record.
- Each lead has a nullable `company_id` relationship while retaining its
  existing `company_name` field for compatibility.
- Lead CSV imports create or enrich company profiles from supplemental company
  columns; company CSV imports validate the 11-column dataset and create or
  update company profiles and their primary-contact leads.
- Dashboard scores are calculated from the latest saved lead/company fields
  using the documented transparent baseline, not a conversion-probability
  model. Stored score artifacts are historical snapshots.
- Notifications are persisted only for actual workspace events.

## Main API routes

| Route | Purpose |
| --- | --- |
| `GET/POST /api/leads/` | List or create leads |
| `GET/PATCH/DELETE /api/leads/{lead_id}` | Read, update, or delete a lead |
| `POST /api/leads/bulk-import/preview` | Validate and preview a lead CSV |
| `POST /api/leads/bulk-import` | Import valid leads without removing existing records |
| `GET/POST /api/companies/` | List or create company profiles |
| `GET/PATCH /api/companies/{company_id}` | Read or update a company |
| `GET /api/companies/{company_id}/leads` | List leads associated with a company |
| `POST /api/companies/bulk-import/preview` | Validate and preview company CSV |
| `POST /api/companies/bulk-import` | Insert or update company profiles |
| `POST /api/ai/companies/{company_id}/analyze` | Analyze a saved company profile with Gemini |
| `POST /api/ai/leads/{lead_id}/insights` | Generate saved lead insights with Gemini |
| `POST /api/ai/leads/{lead_id}/score` | Calculate and save a lead qualification score |
| `POST /api/ai/outreach/emails` | Generate and save a personalized email draft |
| `GET /api/ai/outreach/emails?lead_id=...` | Read saved email-draft history |
| `GET /api/dashboard/?company_id=...` | Get live KPI and chart aggregates |
| `GET /api/notifications/` | Read persisted notifications and unread count |
| `PATCH /api/notifications/{id}/read` | Mark one notification as read |
| `POST /api/notifications/read-all` | Mark all notifications as read |

Gemini-backed routes return a configuration error when `GEMINI_API_KEY` is not
available. They do not substitute canned AI responses.

## Gemini company and lead intelligence

The backend uses the official `google-genai` SDK and defaults to the
`gemini-3.5-flash-lite` model; `GEMINI_MODEL` may override that selection in the
backend environment. The reusable service reads
`GEMINI_API_KEY` from the backend environment and never returns or logs its
value. Company analysis uses the saved company profile; lead insights resolve
the selected lead and its linked company from PostgreSQL before prompting the
model. Neither flow fetches company websites or claims unverified facts.

The structured company analysis includes profile insights, potential needs,
challenges/risks, sales opportunities, and recommended next actions. Lead
insights include qualification insights, potential needs and opportunities,
possible challenges, and a recommended next action. Previously saved lead
insight history remains readable.

Try these routes in the app at **Lead Intelligence** after selecting a company
and/or lead:

- `POST /api/ai/companies/{company_id}/analyze` analyzes the selected saved
  company.
- `POST /api/ai/leads/{lead_id}/insights` generates insights for the selected
  saved lead; an optional body can provide verified context:
  `{"additional_context":"..."}`.
- `GET /api/ai/leads/{lead_id}/insights` returns saved insight history.

Missing configuration returns HTTP 503; Gemini API failures or malformed
structured output return a sanitized HTTP 502 message. The backend tests mock
the SDK and do not send prompts or credentials to Gemini.
