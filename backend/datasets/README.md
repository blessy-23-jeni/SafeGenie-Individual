# Synthetic SalesGenie datasets

These CSV files are fictional development and demonstration data. They do not
represent real people, companies, or customer behaviour, and they do not
establish validated predictive accuracy.

Run `python backend/datasets/regenerate_datasets.py` from the project root (or
run the script directly from any working directory) to regenerate all three
files. The generator uses Python's standard library and a fixed seed, so the
same files are produced each time. It validates expected row counts, blank
cells, duplicates, and company email, website, phone, and employee-count
formats after writing.

All lead email addresses use the reserved `example.com` domain. Company
websites use the reserved `.example` domain. Contact addresses use
`contacts.example.com`; telephone numbers use fictional 555-01xx ranges. The
generator writes only these CSV files; it does not connect to PostgreSQL or
alter database records.

## `leads_dataset.csv`

Contains 200 fictional people and company associations. The first seven fields
map to the existing PostgreSQL `Lead` model/importer where applicable. Use the
lead import UI to preview and import; `industry`, `company_size`, and `country`
are supplemental dataset columns and are not fields on the current Lead model.

| Column | Description |
| --- | --- |
| `first_name` | Fictional lead first name. |
| `last_name` | Fictional lead last name. |
| `email` | Unique synthetic address at `example.com`. |
| `company_name` | Fictional company associated with the lead. |
| `job_title` | Synthetic business role. |
| `industry` | Company industry category. |
| `company_size` | Approximate employee band, such as `11-50`. |
| `country` | Country associated with the fictional company. |
| `status` | Lead pipeline status: `NEW`, `CONTACTED`, `QUALIFIED`, or `CONVERTED`. |
| `notes` | Synthetic qualification or follow-up note. |

The importer maps the model's required fields (`first_name`, `last_name`,
`email`, and `company_name`) and optional `job_title`, `status`, and `notes`;
supplemental columns can be left unmapped.

## `company_dataset.csv`

Contains 120 fictional companies, each with a synthetic primary contact, for
company-oriented screens and demos. Importing it through the company dataset
interface creates or updates the company profile and associates the primary
contact as a lead. The numeric employee count also populates the company's
employee-size band in the application.

| Column | Description |
| --- | --- |
| `company_name` | Unique fictional company name. |
| `industry` | Synthetic industry category. |
| `contact_person` | Fictional primary contact name, not a real person. |
| `email` | Unique synthetic contact email at `contacts.example.com`. |
| `phone` | Fictional phone number using a reserved 555-01xx range. |
| `website` | Reserved `.example` URL; not a real company website. |
| `employee_count` | Synthetic non-negative company employee count. |
| `location` | Fictional record's country/city category. |
| `description` | Synthetic company description. |
| `technologies` | Illustrative synthetic technology stack. |
| `status` | Synthetic company lifecycle label. |

## `lead_scoring_dataset.csv`

Contains 300 fictional scoring examples. Engagement metrics and conversion
labels are arbitrary synthetic values for development and demonstration only;
they are not observed customer activity, causal relationships, or a validated
training/evaluation set.

| Column | Description |
| --- | --- |
| `lead_id` | Unique synthetic identifier (`LEAD-0001` format). |
| `job_title` | Synthetic business role. |
| `industry` | Synthetic industry category. |
| `company_size` | Approximate employee band. |
| `email_engagement` | Synthetic integer engagement count from 0 to 10. |
| `website_visits` | Synthetic integer visit count from 0 to 25. |
| `meeting_requested` | Synthetic binary indicator (`0` or `1`). |
| `converted` | Synthetic binary outcome (`0` or `1`); both outcomes are present. |

## `sales_transactions_dataset.csv`

Contains fictional historical B2B product sales transactions (December 2024 through
November 2026) generated deterministically by
`backend/datasets/generate_sales_dataset.py` (fixed seed) because the CRM
lead/company/scoring datasets do not contain transaction dates, products,
salespeople, revenue, or cost fields. These records are **synthetic development
data** and do not represent real company sales.

| Column | Description |
| --- | --- |
| `transaction_id` | Unique synthetic sale identifier (`SALE-0001` format). |
| `sale_date` | ISO transaction date (`YYYY-MM-DD`). |
| `product_name` | Fictional software module or suite name. |
| `product_category` | Product category (`Platform`, `AI Modules`, `Automation`, `Integrations`, `Analytics`). |
| `salesperson` | Fictional sales representative name. |
| `region` | Fictional sales region (`North America`, `Europe`, `APAC`, `LATAM`). |
| `units_sold` | Synthetic positive integer quantity sold. |
| `unit_price` | Synthetic unit selling price (USD). |
| `unit_cost` | Synthetic unit delivery cost (USD), enabling profit calculation. |
| `revenue` | `units_sold * unit_price` (USD). |
| `cost` | `units_sold * unit_cost` (USD). |
| `profit` | `revenue - cost` (USD). |
