import csv
import io
import json
import os
import re
import zipfile
from dataclasses import dataclass
from typing import Any
from xml.etree.ElementTree import ParseError

from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException
from pydantic import ValidationError
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.schemas.company import CompanyCreate
from app.models.lead import Lead
from app.schemas.lead import LeadCreate
from app.services.companies import company_data_from_values

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_UNCOMPRESSED_XLSX_BYTES = 25 * 1024 * 1024
MAX_ROWS = 10_000
MAX_COLUMNS = 200
SAMPLE_LIMIT = 10
IMPORT_FIELDS = (
    "first_name",
    "last_name",
    "email",
    "phone",
    "company_name",
    "job_title",
    "status",
    "deal_value",
    "notes",
)
REQUIRED_FIELDS = ("first_name", "last_name", "email", "company_name")
ALLOWED_STATUSES = {
    "NEW",
    "CONTACTED",
    "QUALIFIED",
    "PROPOSAL",
    "NEGOTIATION",
    "CONVERTED",
}
FIELD_LABELS = {
    "first_name": "First name",
    "last_name": "Last name",
    "email": "Email",
    "phone": "Phone",
    "company_name": "Company",
    "job_title": "Job title",
    "status": "Status",
    "deal_value": "Deal value",
    "notes": "Notes",
}
HEADER_ALIASES = {
    "first_name": {"firstname", "first", "givenname"},
    "last_name": {"lastname", "last", "surname", "familyname"},
    "email": {"email", "emailaddress", "mail"},
    "phone": {"phone", "phonenumber", "telephone", "mobile"},
    "company_name": {
        "company",
        "companyname",
        "organization",
        "organisation",
        "account",
        "accountname",
    },
    "job_title": {"jobtitle", "title", "position", "role"},
    "status": {"status", "leadstatus"},
    "deal_value": {"dealvalue", "dealamount", "amount", "opportunityvalue", "value"},
    "notes": {"notes", "note", "description", "comments"},
}


class LeadImportError(ValueError):
    pass


@dataclass
class SourceRow:
    row_number: int
    values: dict[str, str]
    errors: list[str]


@dataclass
class ParsedDataset:
    filename: str
    columns: list[str]
    rows: list[SourceRow]
    ignored_blank_rows: int
    sheet_name: str | None = None


def _safe_filename(filename: str) -> str:
    return os.path.basename(filename.replace("\\", "/"))


def _cell_text(value: Any) -> str:
    if value is None:
        return ""
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value).strip()


def _validate_headers(raw_headers: list[Any]) -> list[str]:
    if not raw_headers:
        raise LeadImportError("The uploaded file does not contain a header row.")
    if len(raw_headers) > MAX_COLUMNS:
        raise LeadImportError(f"Files may contain at most {MAX_COLUMNS} columns.")

    headers = [_cell_text(value) for value in raw_headers]
    if any(not header for header in headers):
        raise LeadImportError("Every source column must have a non-empty header.")
    normalized = [header.casefold() for header in headers]
    if len(set(normalized)) != len(normalized):
        raise LeadImportError("Column headers must be unique, ignoring letter case.")
    return headers


def _parse_csv(filename: str, content: bytes) -> ParsedDataset:
    try:
        text = content.decode("utf-8-sig")
        reader = csv.reader(io.StringIO(text, newline=""), strict=True)
        raw_headers = next(reader, None)
        columns = _validate_headers(raw_headers or [])
        rows: list[SourceRow] = []
        ignored_blank_rows = 0

        for row_number, values in enumerate(reader, start=2):
            if row_number - 1 > MAX_ROWS:
                raise LeadImportError(f"Files may contain at most {MAX_ROWS} data rows.")
            if not any(value.strip() for value in values):
                ignored_blank_rows += 1
                continue
            errors: list[str] = []
            if len(values) != len(columns):
                errors.append(
                    f"Row has {len(values)} columns; expected {len(columns)}."
                )
            padded = (values + [""] * len(columns))[: len(columns)]
            rows.append(
                SourceRow(
                    row_number=row_number,
                    values=dict(zip(columns, padded)),
                    errors=errors,
                )
            )
        return ParsedDataset(
            filename=_safe_filename(filename),
            columns=columns,
            rows=rows,
            ignored_blank_rows=ignored_blank_rows,
        )
    except UnicodeDecodeError as error:
        raise LeadImportError("CSV files must use UTF-8 encoding.") from error
    except (csv.Error, StopIteration) as error:
        raise LeadImportError("The CSV file could not be parsed.") from error


def _parse_xlsx(filename: str, content: bytes) -> ParsedDataset:
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            entries = archive.infolist()
            if len(entries) > 1_000:
                raise LeadImportError("The Excel workbook contains too many internal files.")
            if sum(entry.file_size for entry in entries) > MAX_UNCOMPRESSED_XLSX_BYTES:
                raise LeadImportError("The expanded Excel workbook exceeds the size limit.")
            names = set(archive.namelist())
            if "[Content_Types].xml" not in names or "xl/workbook.xml" not in names:
                raise LeadImportError("The uploaded file is not a valid .xlsx workbook.")

        workbook = load_workbook(
            io.BytesIO(content),
            read_only=True,
            data_only=False,
            keep_links=False,
        )
        try:
            if not workbook.worksheets:
                raise LeadImportError("The Excel workbook does not contain a worksheet.")
            worksheet = workbook.worksheets[0]
            row_iterator = worksheet.iter_rows()
            header_cells = next(row_iterator, None)
            if header_cells is None:
                raise LeadImportError("The Excel worksheet is empty.")
            columns = _validate_headers([cell.value for cell in header_cells])
            rows: list[SourceRow] = []
            ignored_blank_rows = 0

            for row_number, cells in enumerate(row_iterator, start=2):
                if row_number - 1 > MAX_ROWS:
                    raise LeadImportError(
                        f"Files may contain at most {MAX_ROWS} data rows."
                    )
                values = [cell.value for cell in cells[: len(columns)]]
                if not any(_cell_text(value) for value in values):
                    ignored_blank_rows += 1
                    continue
                errors = []
                if any(cell.data_type == "f" for cell in cells[: len(columns)]):
                    errors.append("Formula cells are not allowed.")
                padded = (values + [None] * len(columns))[: len(columns)]
                rows.append(
                    SourceRow(
                        row_number=row_number,
                        values={
                            header: _cell_text(value)
                            for header, value in zip(columns, padded)
                        },
                        errors=errors,
                    )
                )
            return ParsedDataset(
                filename=_safe_filename(filename),
                columns=columns,
                rows=rows,
                ignored_blank_rows=ignored_blank_rows,
                sheet_name=worksheet.title,
            )
        finally:
            workbook.close()
    except LeadImportError:
        raise
    except (
        InvalidFileException,
        KeyError,
        OSError,
        RuntimeError,
        ValueError,
        zipfile.BadZipFile,
        ParseError,
    ) as error:
        raise LeadImportError("The Excel workbook could not be parsed.") from error


def parse_lead_dataset(filename: str, content: bytes) -> ParsedDataset:
    safe_name = _safe_filename(filename)
    if not safe_name or "." not in safe_name:
        raise LeadImportError("Choose a CSV or .xlsx file.")
    extension = safe_name.rsplit(".", 1)[1].casefold()
    if extension not in {"csv", "xlsx"}:
        raise LeadImportError("Only CSV and .xlsx files are supported.")
    if not content:
        raise LeadImportError("The uploaded file is empty.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise LeadImportError("Files may not exceed 5 MB.")

    if extension == "csv":
        return _parse_csv(safe_name, content)
    if not content.startswith(b"PK\x03\x04"):
        raise LeadImportError("The uploaded file is not a valid .xlsx workbook.")
    return _parse_xlsx(safe_name, content)


def infer_column_mapping(columns: list[str]) -> dict[str, str]:
    mapping = {field: "" for field in IMPORT_FIELDS}
    aliases = {
        alias: field
        for field, names in HEADER_ALIASES.items()
        for alias in names
    }
    for column in columns:
        normalized = re.sub(r"[^a-z0-9]", "", column.casefold())
        field = aliases.get(normalized)
        if field and not mapping[field]:
            mapping[field] = column
    return mapping


def parse_column_mapping(
    raw_mapping: str | None,
    columns: list[str],
) -> dict[str, str]:
    if not raw_mapping:
        return infer_column_mapping(columns)
    try:
        supplied = json.loads(raw_mapping)
    except json.JSONDecodeError as error:
        raise LeadImportError("Column mapping must be valid JSON.") from error
    if not isinstance(supplied, dict):
        raise LeadImportError("Column mapping must be an object.")

    mapping = {field: "" for field in IMPORT_FIELDS}
    for field, column in supplied.items():
        if field not in mapping:
            raise LeadImportError(f"Unknown lead field in mapping: {field}.")
        if not isinstance(column, str):
            raise LeadImportError(f"Column mapping for {FIELD_LABELS[field]} is invalid.")
        if column and column not in columns:
            raise LeadImportError(
                f"Mapped column for {FIELD_LABELS[field]} is not in the uploaded file."
            )
        mapping[field] = column
    return mapping


def _validated_lead(
    row: SourceRow,
    mapping: dict[str, str],
) -> tuple[LeadCreate | None, list[str], str | None]:
    errors = list(row.errors)
    mapped_values = {
        field: row.values.get(mapping[field], "").strip() if mapping[field] else ""
        for field in IMPORT_FIELDS
    }
    for field in REQUIRED_FIELDS:
        if not mapping[field]:
            errors.append(f"Map a source column to {FIELD_LABELS[field]}.")
    if errors:
        return None, errors, mapped_values["email"] or None

    status = mapped_values["status"].upper() or "NEW"
    if status not in ALLOWED_STATUSES:
        errors.append(
            "Status must be New, Contacted, Qualified, Proposal, Negotiation, or Converted."
        )

    raw_deal_value = mapped_values.get("deal_value", "")
    parsed_deal_value: float | None = None
    if raw_deal_value:
        cleaned_deal_value = raw_deal_value.replace(",", "").replace("$", "").strip()
        try:
            parsed_deal_value = float(cleaned_deal_value)
        except ValueError:
            errors.append("Deal Value must be a valid number.")

    lead_data: dict[str, Any] = {
        "first_name": mapped_values["first_name"],
        "last_name": mapped_values["last_name"],
        "email": mapped_values["email"],
        "phone": mapped_values["phone"] or None,
        "company_name": mapped_values["company_name"],
        "status": status,
        "deal_value": parsed_deal_value,
        "job_title": mapped_values["job_title"] or None,
        "notes": mapped_values["notes"] or None,
    }
    if errors:
        return None, errors, mapped_values["email"] or None

    try:
        lead = LeadCreate.model_validate(lead_data)
    except ValidationError as error:
        for detail in error.errors(include_input=False):
            field = str(detail["loc"][0]) if detail["loc"] else "row"
            message = (
                "Enter a valid email address."
                if field == "email"
                else f"{FIELD_LABELS.get(field, 'Row')}: {detail['msg']}"
            )
            errors.append(message)
        return None, errors, mapped_values["email"] or None

    company_data = company_data_from_values(row.values)
    try:
        CompanyCreate.model_validate(
            {"company_name": lead.company_name, **company_data}
        )
    except ValidationError as error:
        for detail in error.errors(include_input=False):
            errors.append(f"Company {detail['loc'][0]}: {detail['msg']}")
        return None, errors, mapped_values["email"] or None

    normalized_email = str(lead.email).casefold()
    lead = lead.model_copy(update={"email": normalized_email})
    return lead, [], normalized_email


def _find_existing_emails(
    db: Session,
    emails: set[str],
    *,
    user_id: str | None = None,
) -> set[str]:
    existing: set[str] = set()
    email_list = list(emails)
    user_filter = (
        Lead.user_id == user_id
        if user_id is not None
        else Lead.user_id.is_(None)
    )
    for offset in range(0, len(email_list), 500):
        batch = email_list[offset : offset + 500]
        existing.update(
            value
            for (value,) in db.query(func.lower(Lead.email))
            .filter(user_filter, func.lower(Lead.email).in_(batch))
            .all()
        )
    return existing


def inspect_lead_dataset(
    db: Session,
    dataset: ParsedDataset,
    mapping: dict[str, str],
    *,
    user_id: str | None = None,
) -> dict[str, Any]:
    candidates: list[tuple[SourceRow, LeadCreate, str]] = []
    issues: list[dict[str, Any]] = []
    candidate_emails: set[str] = set()
    failed_count = 0

    for row in dataset.rows:
        lead, errors, email = _validated_lead(row, mapping)
        if errors or lead is None or email is None:
            failed_count += 1
            issues.append(
                {
                    "row_number": row.row_number,
                    "email": email,
                    "kind": "invalid",
                    "reasons": errors or ["Row could not be validated."],
                }
            )
            continue
        candidates.append((row, lead, email))
        candidate_emails.add(email)

    existing_emails = _find_existing_emails(db, candidate_emails, user_id=user_id)
    seen_emails: set[str] = set()
    valid_records: list[tuple[SourceRow, LeadCreate]] = []
    duplicate_count = 0

    for row, lead, email in candidates:
        if email in existing_emails:
            duplicate_count += 1
            issues.append(
                {
                    "row_number": row.row_number,
                    "email": email,
                    "kind": "duplicate",
                    "reasons": ["A lead with this email already exists."],
                }
            )
        elif email in seen_emails:
            duplicate_count += 1
            issues.append(
                {
                    "row_number": row.row_number,
                    "email": email,
                    "kind": "duplicate",
                    "reasons": ["This email appears more than once in the uploaded file."],
                }
            )
        else:
            seen_emails.add(email)
            valid_records.append((row, lead))

    return {
        "filename": dataset.filename,
        "sheet_name": dataset.sheet_name,
        "columns": dataset.columns,
        "mapping": mapping,
        "total_rows": len(dataset.rows),
        "valid_count": len(valid_records),
        "failed_count": failed_count,
        "duplicate_count": duplicate_count,
        "company_count": len(
            {lead.company_name.casefold() for _, lead in valid_records}
        ),
        "ignored_blank_rows": dataset.ignored_blank_rows,
        "sample_rows": [
            {"row_number": row.row_number, "values": row.values}
            for row in dataset.rows[:SAMPLE_LIMIT]
        ],
        "issues": issues,
        "valid_records": valid_records,
    }
