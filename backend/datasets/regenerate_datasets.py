"""Generate deterministic, fictional SalesGenie development datasets."""

import csv
import random
import re
from pathlib import Path


OUTPUT_DIR = Path(__file__).resolve().parent
SEED = 20261125

LEAD_COLUMNS = (
    "first_name",
    "last_name",
    "email",
    "company_name",
    "job_title",
    "industry",
    "company_size",
    "country",
    "status",
    "notes",
)
COMPANY_COLUMNS = (
    "company_name",
    "industry",
    "contact_person",
    "email",
    "phone",
    "website",
    "employee_count",
    "location",
    "description",
    "technologies",
    "status",
)
SCORING_COLUMNS = (
    "lead_id",
    "job_title",
    "industry",
    "company_size",
    "email_engagement",
    "website_visits",
    "meeting_requested",
    "converted",
)

FIRST_NAMES = (
    "Aven",
    "Bren",
    "Cira",
    "Dalen",
    "Elow",
    "Faren",
    "Galen",
    "Halen",
    "Ivara",
    "Jorin",
    "Kalen",
    "Liora",
    "Maren",
    "Neris",
    "Orin",
    "Pella",
    "Quorin",
    "Riven",
    "Sela",
    "Tarin",
    "Ulen",
    "Vela",
    "Wren",
    "Xeran",
    "Yara",
    "Zorin",
)
LAST_NAMES = (
    "Aldren",
    "Bexley",
    "Corven",
    "Darrow",
    "Elsen",
    "Fallow",
    "Gilden",
    "Harrow",
    "Iver",
    "Jast",
    "Kestrel",
    "Linden",
    "Morrow",
    "Nollan",
    "Orwick",
    "Pryce",
    "Quillan",
    "Rellin",
    "Sable",
    "Tarrow",
    "Upton",
    "Voss",
    "Weller",
    "Xanthe",
    "Yarrow",
    "Zeller",
)
COMPANY_STEMS = (
    "Avenro", "Brinova", "Caldris", "Doventa", "Elarin",
    "Fenlora", "Gaventra", "Halvori", "Iverna", "Jorvex",
    "Kelmora", "Lunaris", "Mavento", "Nerovia", "Orlenta",
    "Praxora", "Quenari", "Ravello", "Solvanta", "Torvani",
    "Ulvora", "Velmira", "Wexforda", "Xandria", "Yorvanta",
    "Zelvori", "Ardeniq", "Belvaro", "Cirevon", "Delmira",
    "Evermont", "Flarion", "Gravena", "Helvexa", "Isolara",
    "Jandora", "Korvella", "Lextara", "Mirevon", "Novaris",
    "Ostara", "Pellora", "Qorvex", "Rendora", "Senvora",
    "Tavaris", "Umbrava", "Virelia", "Wendor", "Xelora",
)
COMPANY_SUFFIXES = (
    "Analytics",
    "Systems",
    "Solutions",
    "Works",
    "Technologies",
    "Labs",
    "Digital",
)
INDUSTRIES = (
    "Business Software",
    "Financial Services",
    "Healthcare Technology",
    "Manufacturing",
    "Retail and E-commerce",
    "Logistics",
    "Education Technology",
    "Energy",
    "Professional Services",
    "Telecommunications",
)
COMPANY_SIZES = ("1-10", "11-50", "51-200", "201-500", "501-1000", "1001+")
COUNTRIES = (
    "Canada",
    "Ireland",
    "Netherlands",
    "New Zealand",
    "Singapore",
    "United Kingdom",
    "United States",
)
LOCATIONS = (
    "Toronto, Canada",
    "Dublin, Ireland",
    "Rotterdam, Netherlands",
    "Wellington, New Zealand",
    "Singapore",
    "Manchester, United Kingdom",
    "Austin, United States",
)
JOB_TITLES = (
    "Chief Operations Officer",
    "Chief Technology Officer",
    "Director of Business Development",
    "Director of Customer Experience",
    "Founder",
    "Head of Revenue Operations",
    "Marketing Manager",
    "Operations Manager",
    "Product Manager",
    "Sales Development Representative",
    "Senior Account Executive",
    "VP of Growth",
)
STATUSES = ("NEW", "CONTACTED", "QUALIFIED", "CONVERTED")
NOTES = (
    "Synthetic record for development testing; discovery call not yet scheduled.",
    "Fictional prospect interested in reviewing workflow automation options.",
    "Synthetic lead; requested a follow-up after the next planning cycle.",
    "Fictional contact; needs assessment is still to be confirmed.",
    "Synthetic record with a completed introductory discussion.",
    "Fictional prospect evaluating reporting and integration requirements.",
    "Synthetic lead; timing and budget have not been established.",
)
DESCRIPTIONS = (
    "Fictional mid-market provider of workflow and data-management tools.",
    "Synthetic business serving regional customers with digital operations.",
    "Fictional technology firm focused on secure, connected business services.",
    "Synthetic organization modernizing customer and internal workflows.",
    "Fictional provider of analytics and process-improvement solutions.",
)
TECHNOLOGIES = (
    "AWS, Salesforce, Power BI",
    "Azure, HubSpot, PostgreSQL",
    "Google Cloud, Snowflake, Tableau",
    "AWS, Microsoft Dynamics, Python",
    "Azure, Salesforce, Kubernetes",
    "Google Cloud, HubSpot, Looker",
    "AWS, PostgreSQL, React",
    "Azure, SAP, Power BI",
)
COMPANY_STATUSES = ("Prospect", "Evaluation", "Active", "Partner")
FICTIONAL_AREA_CODES = ("202", "303", "415", "646")


def build_companies(rng: random.Random) -> list[dict[str, str]]:
    companies = []
    for index in range(120):
        stem = COMPANY_STEMS[index % len(COMPANY_STEMS)]
        suffix = COMPANY_SUFFIXES[index // len(COMPANY_STEMS)]
        industry = INDUSTRIES[index % len(INDUSTRIES)]
        first_name = FIRST_NAMES[index % len(FIRST_NAMES)]
        last_name = LAST_NAMES[(index // len(FIRST_NAMES) + index) % len(LAST_NAMES)]
        phone_number = 100 + (index % 100)
        companies.append(
            {
                "company_name": f"{stem} {suffix}",
                "industry": industry,
                "contact_person": f"{first_name} {last_name}",
                "email": (
                    f"{first_name.lower()}.{last_name.lower()}.{index + 1:04d}"
                    "@contacts.example.com"
                ),
                "phone": (
                    f"+1-{FICTIONAL_AREA_CODES[index // 100]}-555-{phone_number:04d}"
                ),
                "website": f"https://{stem.lower()}-{index + 1:03d}.example",
                "employee_count": str(rng.choice((8, 24, 42, 85, 160, 320, 740, 1250))),
                "location": LOCATIONS[index % len(LOCATIONS)],
                "description": rng.choice(DESCRIPTIONS),
                "technologies": rng.choice(TECHNOLOGIES),
                "status": COMPANY_STATUSES[index % len(COMPANY_STATUSES)],
            }
        )
    return companies


def build_leads(
    rng: random.Random,
    companies: list[dict[str, str]],
) -> list[dict[str, str]]:
    leads = []
    for index in range(200):
        company = rng.choice(companies)
        employee_count = int(company["employee_count"])
        company_size = (
            "1-10"
            if employee_count <= 10
            else "11-50"
            if employee_count <= 50
            else "51-200"
            if employee_count <= 200
            else "201-500"
            if employee_count <= 500
            else "501-1000"
            if employee_count <= 1000
            else "1001+"
        )
        first_name = FIRST_NAMES[index % len(FIRST_NAMES)]
        last_name = LAST_NAMES[(index // len(FIRST_NAMES) + index) % len(LAST_NAMES)]
        leads.append(
            {
                "first_name": first_name,
                "last_name": last_name,
                "email": f"{first_name.lower()}.{last_name.lower()}.{index + 1:03d}@example.com",
                "company_name": company["company_name"],
                "job_title": rng.choice(JOB_TITLES),
                "industry": company["industry"],
                "company_size": company_size,
                "country": company["location"].rsplit(", ", 1)[-1],
                "status": STATUSES[index % len(STATUSES)],
                "notes": rng.choice(NOTES),
            }
        )
    return leads


def build_scoring_leads(rng: random.Random) -> list[dict[str, str | int]]:
    records = []
    for index in range(300):
        records.append(
            {
                "lead_id": f"LEAD-{index + 1:04d}",
                "job_title": rng.choice(JOB_TITLES),
                "industry": rng.choice(INDUSTRIES),
                "company_size": rng.choice(COMPANY_SIZES),
                "email_engagement": rng.randint(0, 10),
                "website_visits": rng.randint(0, 25),
                "meeting_requested": int(rng.random() < 0.3),
                "converted": int(rng.random() < 0.35),
            }
        )
    return records


def write_csv(
    filename: str,
    columns: tuple[str, ...],
    rows: list[dict[str, str | int]],
) -> None:
    with (OUTPUT_DIR / filename).open("w", encoding="utf-8", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=columns)
        writer.writeheader()
        writer.writerows(rows)


def validate_dataset(
    filename: str,
    columns: tuple[str, ...],
    expected_rows: int,
    unique_column: str,
) -> None:
    with (OUTPUT_DIR / filename).open(
        "r", encoding="utf-8", newline=""
    ) as source:
        reader = csv.DictReader(source)
        if tuple(reader.fieldnames or ()) != columns:
            raise ValueError(f"{filename}: unexpected column names or order.")
        rows = list(reader)

    if len(rows) != expected_rows:
        raise ValueError(
            f"{filename}: expected {expected_rows} rows, found {len(rows)}."
        )
    if any(not value.strip() for row in rows for value in row.values()):
        raise ValueError(f"{filename}: missing or blank cell found.")
    if len({row[unique_column] for row in rows}) != len(rows):
        raise ValueError(f"{filename}: duplicate {unique_column} found.")
    if len({tuple(row[column] for column in columns) for row in rows}) != len(rows):
        raise ValueError(f"{filename}: duplicate full record found.")
    print(
        f"Validated {filename}: {len(rows)} rows, no missing values, "
        f"no duplicate {unique_column} or full records."
    )


def validate_company_dataset() -> None:
    with (OUTPUT_DIR / "company_dataset.csv").open(
        "r", encoding="utf-8", newline=""
    ) as source:
        rows = list(csv.DictReader(source))
    email_pattern = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    phone_pattern = re.compile(r"^\+1-(202|303|415|646)-555-01\d{2}$")
    for row in rows:
        if not email_pattern.fullmatch(row["email"]):
            raise ValueError(f"Invalid synthetic email: {row['email']}")
        if not row["website"].startswith("https://") or not row["website"].endswith(
            ".example"
        ):
            raise ValueError(f"Invalid reserved example website: {row['website']}")
        if not row["employee_count"].isdigit():
            raise ValueError(
                f"Invalid employee_count for {row['company_name']}."
            )
        if not phone_pattern.fullmatch(row["phone"]):
            raise ValueError(f"Invalid synthetic phone: {row['phone']}")
    if len({row["email"].casefold() for row in rows}) != len(rows):
        raise ValueError("Company contact email addresses must be unique.")
    if len({row["phone"] for row in rows}) != len(rows):
        raise ValueError("Company phone numbers must be unique.")
    print("Validated company email, website, phone, and employee_count formats.")


def main() -> None:
    rng = random.Random(SEED)
    companies = build_companies(rng)
    leads = build_leads(rng, companies)
    scoring_leads = build_scoring_leads(rng)

    write_csv("leads_dataset.csv", LEAD_COLUMNS, leads)
    write_csv("company_dataset.csv", COMPANY_COLUMNS, companies)
    write_csv("lead_scoring_dataset.csv", SCORING_COLUMNS, scoring_leads)

    validate_dataset("leads_dataset.csv", LEAD_COLUMNS, 200, "email")
    validate_dataset("company_dataset.csv", COMPANY_COLUMNS, 120, "company_name")
    validate_dataset("lead_scoring_dataset.csv", SCORING_COLUMNS, 300, "lead_id")
    validate_company_dataset()

    statuses = {row["status"] for row in leads}
    if not statuses.issubset({"NEW", "CONTACTED", "QUALIFIED", "CONVERTED"}):
        raise ValueError("Leads contain a status not accepted by the Lead importer.")
    conversions = {int(row["converted"]) for row in scoring_leads}
    if conversions != {0, 1}:
        raise ValueError("Scoring data must contain converted and non-converted rows.")
    print("Validated accepted lead statuses and both scoring conversion outcomes.")


if __name__ == "__main__":
    main()
