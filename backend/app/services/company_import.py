import csv
import io
import re
from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.company import Company
from app.models.lead import Lead
from app.schemas.company import CompanyCreate

MAX_COMPANY_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_COMPANY_ROWS = 10_000
COMPANY_DATASET_COLUMNS = (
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
COMPANY_FIELDS = (
    "company_name",
    "industry",
    "website",
    "company_size",
    "location",
    "description",
    "business_needs",
    "contact_person",
    "email",
    "phone",
    "employee_count",
    "technologies",
    "status",
)
COMPANY_ALIASES = {
    "company_name": {"company", "companyname", "organization", "organisation"},
    "industry": {"industry", "sector"},
    "website": {"website", "companywebsite", "url"},
    "company_size": {"companysize", "size"},
    "location": {"location", "country", "city"},
    "description": {"description", "companydescription", "overview"},
    "business_needs": {"businessneeds", "needs", "requirements"},
    "contact_person": {"contactperson", "primarycontact"},
    "email": {"email", "contactemail", "primarycontactemail"},
    "phone": {"phone", "phonenumber", "contactphone"},
    "employee_count": {"employeecount", "employees", "headcount"},
    "technologies": {"technologies", "technology", "techstack"},
    "status": {"status", "companystatus"},
}


class CompanyImportError(ValueError):
    pass


@dataclass
class CompanySourceRow:
    row_number: int
    values: dict[str, str]
    source_values: dict[str, str]
    company: CompanyCreate | None
    errors: list[str]
    skip_reason: str | None = None


@dataclass
class ParsedCompanyDataset:
    filename: str
    columns: list[str]
    rows: list[CompanySourceRow]


def _normalized_header(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.casefold())


def parse_company_dataset(filename: str, content: bytes) -> ParsedCompanyDataset:
    if not filename.lower().endswith(".csv"):
        raise CompanyImportError("Company imports must be CSV files.")
    if not content:
        raise CompanyImportError("The uploaded file is empty.")
    if len(content) > MAX_COMPANY_UPLOAD_BYTES:
        raise CompanyImportError("Files may not exceed 5 MB.")
    try:
        reader = csv.reader(
            io.StringIO(content.decode("utf-8-sig"), newline=""),
            strict=True,
        )
        raw_headers = next(reader, None)
        if not raw_headers or any(not item.strip() for item in raw_headers):
            raise CompanyImportError("Every source column must have a non-empty header.")
        columns = [item.strip() for item in raw_headers]
        if len({_normalized_header(item) for item in columns}) != len(columns):
            raise CompanyImportError("Column headers must be unique.")
        aliases = {
            alias: field
            for field, names in COMPANY_ALIASES.items()
            for alias in names
        }
        source_fields: dict[str, str] = {}
        for column in columns:
            field = aliases.get(_normalized_header(column))
            if field:
                if field in source_fields:
                    raise CompanyImportError(
                        f"Multiple columns map to the {field.replace('_', ' ')} field."
                    )
                source_fields[field] = column
        if not source_fields.get("company_name"):
            raise CompanyImportError("Map a source column to Company name.")
        is_primary_dataset = any(
            field in source_fields
            for field in (
                "contact_person",
                "email",
                "phone",
                "employee_count",
                "technologies",
                "status",
            )
        )
        if is_primary_dataset:
            missing_columns = [
                field
                for field in COMPANY_DATASET_COLUMNS
                if field not in source_fields
            ]
            if missing_columns:
                raise CompanyImportError(
                    "The company dataset is missing required columns: "
                    + ", ".join(missing_columns)
                    + "."
                )

        rows = []
        for row_number, values in enumerate(reader, start=2):
            if row_number - 1 > MAX_COMPANY_ROWS:
                raise CompanyImportError(
                    f"Files may contain at most {MAX_COMPANY_ROWS} data rows."
                )
            if not any(value.strip() for value in values):
                rows.append(
                    CompanySourceRow(
                        row_number=row_number,
                        values={field: "" for field in COMPANY_FIELDS},
                        source_values={column: "" for column in columns},
                        company=None,
                        errors=[],
                        skip_reason="Blank row was skipped.",
                    )
                )
                continue
            errors = []
            if len(values) != len(columns):
                errors.append(
                    f"Row has {len(values)} columns; expected {len(columns)}."
                )
            padded = (values + [""] * len(columns))[: len(columns)]
            raw = dict(zip(columns, padded))
            values_by_field = {
                field: raw.get(source_fields.get(field, ""), "").strip()
                for field in COMPANY_FIELDS
            }
            if is_primary_dataset:
                for field in COMPANY_DATASET_COLUMNS:
                    if not values_by_field[field]:
                        errors.append(f"{field.replace('_', ' ')} cannot be blank.")
            company = None
            if not errors:
                try:
                    company = CompanyCreate.model_validate(
                        {
                            key: value or None
                            for key, value in values_by_field.items()
                            if key != "company_name"
                        }
                        | {"company_name": values_by_field["company_name"]}
                    )
                except ValidationError as error:
                    errors.extend(
                        f"{detail['loc'][0]}: {detail['msg']}"
                        for detail in error.errors(include_input=False)
                    )
            rows.append(
                CompanySourceRow(
                    row_number=row_number,
                    values=values_by_field,
                    source_values=raw,
                    company=company,
                    errors=errors,
                )
            )
        return ParsedCompanyDataset(filename, columns, rows)
    except UnicodeDecodeError as error:
        raise CompanyImportError("CSV files must use UTF-8 encoding.") from error
    except csv.Error as error:
        raise CompanyImportError("The CSV file could not be parsed.") from error


def inspect_company_dataset(
    db: Session,
    dataset: ParsedCompanyDataset,
    *,
    user_id: str | None = None,
) -> tuple[dict[str, Any], list[CompanySourceRow]]:
    company_user_filter = (
        Company.user_id == user_id
        if user_id is not None
        else Company.user_id.is_(None)
    )
    lead_user_filter = (
        Lead.user_id == user_id
        if user_id is not None
        else Lead.user_id.is_(None)
    )
    existing_names = {
        name.strip().casefold(): company
        for company, name in db.query(Company, func.lower(Company.company_name))
        .filter(company_user_filter)
        .all()
    }
    contact_emails = {
        row.values["email"].strip().casefold()
        for row in dataset.rows
        if row.values.get("email", "").strip()
    }
    existing_contacts = {
        lead.email.strip().casefold(): lead
        for lead in db.query(Lead)
        .filter(lead_user_filter, func.lower(Lead.email).in_(contact_emails))
        .all()
    } if contact_emails else {}
    existing_company_contacts = {
        company.email.strip().casefold(): company
        for company in db.query(Company)
        .filter(company_user_filter, func.lower(Company.email).in_(contact_emails))
        .all()
        if company.email
    } if contact_emails else {}
    valid_rows = []
    issues: list[dict[str, Any]] = []
    seen_names: set[str] = set()
    seen_contact_emails: set[str] = set()
    failed_count = 0
    duplicate_count = 0
    skipped_count = 0

    for row in dataset.rows:
        if row.skip_reason:
            skipped_count += 1
            issues.append(
                {
                    "row_number": row.row_number,
                    "company_name": None,
                    "kind": "skipped",
                    "reasons": [row.skip_reason],
                }
            )
            continue
        if row.errors or row.company is None:
            failed_count += 1
            issues.append(
                {
                    "row_number": row.row_number,
                    "company_name": row.values.get("company_name") or None,
                    "kind": "invalid",
                    "reasons": row.errors or ["Company row could not be validated."],
                }
            )
            continue
        normalized_name = row.company.company_name.casefold()
        if normalized_name in seen_names:
            duplicate_count += 1
            skipped_count += 1
            issues.append(
                {
                    "row_number": row.row_number,
                    "company_name": row.company.company_name,
                    "kind": "duplicate",
                    "reasons": ["This company appears more than once in the uploaded file."],
                }
            )
            continue
        contact_email = str(row.company.email).strip().casefold() if row.company.email else ""
        if contact_email and contact_email in seen_contact_emails:
            duplicate_count += 1
            skipped_count += 1
            issues.append(
                {
                    "row_number": row.row_number,
                    "company_name": row.company.company_name,
                    "kind": "duplicate",
                    "reasons": ["This contact email appears more than once in the uploaded file."],
                }
            )
            continue
        existing_contact = existing_contacts.get(contact_email)
        existing_company = existing_names.get(normalized_name)
        existing_company_contact = existing_company_contacts.get(contact_email)
        lead_contact_conflict = existing_contact is not None and not (
            existing_contact.company_name.strip().casefold() == normalized_name
            or (
                existing_company is not None
                and existing_contact.company_id == existing_company.id
            )
        )
        company_contact_conflict = existing_company_contact is not None and not (
            existing_company_contact.company_name.strip().casefold() == normalized_name
            or (
                existing_company is not None
                and existing_company_contact.id == existing_company.id
            )
        )
        if lead_contact_conflict or company_contact_conflict:
            failed_count += 1
            issues.append(
                {
                    "row_number": row.row_number,
                    "company_name": row.company.company_name,
                    "kind": "invalid",
                    "reasons": [
                        "The contact email is already associated with a different company."
                    ],
                }
            )
            continue
        seen_names.add(normalized_name)
        if contact_email:
            seen_contact_emails.add(contact_email)
        valid_rows.append(row)

    return (
        {
            "filename": dataset.filename,
            "columns": dataset.columns,
            "total_rows": len(dataset.rows),
            "valid_count": len(valid_rows),
            "failed_count": failed_count,
            "duplicate_count": duplicate_count,
            "skipped_count": skipped_count,
            "sample_rows": [row.source_values for row in dataset.rows[:10]],
            "issues": issues,
            "existing_names": existing_names,
            "existing_contacts": existing_contacts,
            "existing_company_contacts": existing_company_contacts,
        },
        valid_rows,
    )
