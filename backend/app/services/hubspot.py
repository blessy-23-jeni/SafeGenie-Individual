import html
import os
import re
import time
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

import requests
from dotenv import load_dotenv
from pydantic import AnyHttpUrl, EmailStr, TypeAdapter, ValidationError
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.models.company import Company
from app.models.conversation import Conversation
from app.models.lead import Lead
from app.schemas.hubspot import (
    HubSpotEngagementPullResult,
    HubSpotPullSyncResult,
    HubSpotStatusResponse,
    HubSpotSyncIssue,
)
from app.services.companies import employee_band, get_or_create_company
from app.services.lead_import import ALLOWED_STATUSES
from app.services.notifications import add_notification

load_dotenv()

HUBSPOT_API_BASE_URL = "https://api.hubapi.com"
HUBSPOT_PAGE_LIMIT = 100
HUBSPOT_TIMEOUT_SECONDS = 15
FALLBACK_COMPANY_NAME = "Unassigned"

COMPANY_PROPERTIES = (
    "name",
    "industry",
    "website",
    "domain",
    "numberofemployees",
    "city",
    "state",
    "country",
    "description",
    "phone",
)
CONTACT_PROPERTIES = (
    "firstname",
    "lastname",
    "email",
    "phone",
    "company",
    "jobtitle",
    "hs_lead_status",
    "lifecyclestage",
)
MEETING_PROPERTIES = (
    "hs_meeting_title",
    "hs_meeting_body",
    "hs_internal_meeting_notes",
    "hs_meeting_start_time",
    "hs_timestamp",
    "hs_createdate",
)
CALL_PROPERTIES = (
    "hs_call_title",
    "hs_call_body",
    "hs_call_summary",
    "hs_timestamp",
    "hs_createdate",
)
NOTE_PROPERTIES = (
    "hs_note_body",
    "hs_timestamp",
    "hs_createdate",
)

EMAIL_ADAPTER = TypeAdapter(EmailStr)
URL_ADAPTER = TypeAdapter(AnyHttpUrl)

LIFECYCLE_STATUS_MAP = {
    "customer": "CONVERTED",
    "opportunity": "QUALIFIED",
    "salesqualifiedlead": "QUALIFIED",
    "marketingqualifiedlead": "QUALIFIED",
    "lead": "NEW",
    "subscriber": "NEW",
}
LEAD_STATUS_MAP = {
    "CONVERTED": "CONVERTED",
    "CLOSED_WON": "CONVERTED",
    "CUSTOMER": "CONVERTED",
    "NEGOTIATION": "NEGOTIATION",
    "PROPOSAL": "PROPOSAL",
    "QUALIFIED": "QUALIFIED",
    "CONNECTED": "QUALIFIED",
    "OPEN_DEAL": "QUALIFIED",
    "CONTACTED": "CONTACTED",
    "IN_PROGRESS": "CONTACTED",
    "ATTEMPTED_TO_CONTACT": "CONTACTED",
    "NEW": "NEW",
    "OPEN": "NEW",
}


class HubSpotConfigurationError(Exception):
    pass


class HubSpotAPIError(Exception):
    pass


class HubSpotDatabaseError(Exception):
    pass


def _get_access_token() -> str:
    token = os.getenv("HUBSPOT_ACCESS_TOKEN", "").strip()
    if not token:
        raise HubSpotConfigurationError(
            "HubSpot is not configured. Set HUBSPOT_ACCESS_TOKEN in backend/.env."
        )
    return token


def _sanitized_http_error(status_code: int) -> str:
    if status_code in (401, 403):
        return "HubSpot rejected the configured credentials or required scopes."
    if status_code == 400:
        return "HubSpot rejected the request payload as invalid."
    if status_code == 404:
        return "The requested HubSpot API resource was not found."
    if status_code == 409:
        return "A conflicting contact already exists in HubSpot."
    if status_code == 429:
        return "HubSpot rate limit was reached. Try again later."
    if status_code >= 500:
        return "HubSpot is temporarily unavailable. Try again later."
    return f"HubSpot returned an unexpected error (HTTP {status_code})."


def _build_session(token: str) -> requests.Session:
    session = requests.Session()
    session.headers.update(
        {
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
        }
    )
    return session


def _hubspot_request(
    session: requests.Session,
    method: str,
    path: str,
    *,
    params: dict[str, Any] | None = None,
    json_body: dict[str, Any] | None = None,
) -> dict[str, Any]:
    url = f"{HUBSPOT_API_BASE_URL}{path}"
    for attempt in range(2):
        try:
            if method == "GET":
                response = session.get(
                    url,
                    params=params,
                    timeout=HUBSPOT_TIMEOUT_SECONDS,
                )
            elif method == "POST":
                response = session.post(
                    url,
                    params=params,
                    json=json_body,
                    timeout=HUBSPOT_TIMEOUT_SECONDS,
                )
            else:
                response = session.put(
                    url,
                    params=params,
                    json=json_body,
                    timeout=HUBSPOT_TIMEOUT_SECONDS,
                )
        except requests.RequestException as error:
            raise HubSpotAPIError(
                "Unable to reach HubSpot. Check network connectivity and try again."
            ) from error

        if response.status_code == 429 and attempt == 0:
            retry_after_raw = response.headers.get("Retry-After", "1")
            try:
                retry_after = min(max(float(retry_after_raw), 0.1), 3.0)
            except ValueError:
                retry_after = 1.0
            time.sleep(retry_after)
            continue

        if response.status_code == 204:
            return {}

        if response.status_code not in (200, 201):
            raise HubSpotAPIError(_sanitized_http_error(response.status_code))

        try:
            payload = response.json()
        except ValueError as error:
            raise HubSpotAPIError(
                "HubSpot returned an unreadable JSON response."
            ) from error

        if not isinstance(payload, dict):
            raise HubSpotAPIError("HubSpot returned an unexpected response structure.")
        return payload

    raise HubSpotAPIError("HubSpot rate limit was reached. Try again later.")


def _hubspot_get(
    session: requests.Session,
    path: str,
    params: dict[str, Any] | None = None,
) -> dict[str, Any]:
    return _hubspot_request(session, "GET", path, params=params)


def _hubspot_post(
    session: requests.Session,
    path: str,
    json_body: dict[str, Any],
) -> dict[str, Any]:
    return _hubspot_request(session, "POST", path, json_body=json_body)


def _hubspot_put(
    session: requests.Session,
    path: str,
    json_body: dict[str, Any] | None = None,
) -> dict[str, Any]:
    return _hubspot_request(session, "PUT", path, json_body=json_body)


def _fetch_all_objects(
    session: requests.Session,
    object_type: str,
    properties: tuple[str, ...],
    associations: str | None = None,
) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    after: str | None = None
    seen_cursors: set[str] = set()

    while True:
        params: dict[str, Any] = {
            "limit": HUBSPOT_PAGE_LIMIT,
            "properties": ",".join(properties),
        }
        if associations:
            params["associations"] = associations
        if after:
            params["after"] = after

        payload = _hubspot_get(
            session,
            f"/crm/v3/objects/{object_type}",
            params=params,
        )
        batch = payload.get("results")
        if batch is None:
            batch = []
        if not isinstance(batch, list):
            raise HubSpotAPIError("HubSpot returned an unexpected records list.")
        records.extend(item for item in batch if isinstance(item, dict))

        paging = payload.get("paging")
        next_page = paging.get("next") if isinstance(paging, dict) else None
        next_after = next_page.get("after") if isinstance(next_page, dict) else None
        if not next_after or not isinstance(next_after, str):
            break
        if next_after in seen_cursors:
            raise HubSpotAPIError("HubSpot pagination cursor repeated unexpectedly.")
        seen_cursors.add(next_after)
        after = next_after

    return records


def _clean_text(value: Any, max_length: int | None = None) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    if max_length is not None:
        return text[:max_length].strip() or None
    return text


def _normalize_website(website_raw: Any, domain_raw: Any) -> str | None:
    for candidate in (website_raw, domain_raw):
        text = _clean_text(candidate)
        if not text:
            continue
        if "://" not in text:
            text = f"https://{text}"
        if len(text) > 500:
            continue
        try:
            normalized = str(URL_ADAPTER.validate_python(text))
        except ValidationError:
            continue
        if len(normalized) <= 500:
            return normalized
    return None


def _normalize_email(email_raw: Any) -> str | None:
    text = _clean_text(email_raw, max_length=255)
    if not text:
        return None
    try:
        validated = str(EMAIL_ADAPTER.validate_python(text)).strip().casefold()
    except ValidationError:
        return None
    return validated if len(validated) <= 255 else None


def _parse_employee_count(raw_value: Any) -> int | None:
    text = _clean_text(raw_value)
    if not text:
        return None
    try:
        parsed = int(float(text))
    except ValueError:
        return None
    if 0 <= parsed <= 100_000_000:
        return parsed
    return None


def _extract_hubspot_company_name(props: dict[str, Any]) -> str | None:
    direct_name = _clean_text(props.get("name"), max_length=255)
    if direct_name:
        return direct_name

    for candidate in (props.get("domain"), props.get("website")):
        text = _clean_text(candidate, max_length=500)
        if not text:
            continue
        parsed = urlparse(text if "://" in text else f"https://{text}")
        hostname = _clean_text(parsed.hostname, max_length=255)
        if hostname:
            return hostname
    return None


def _format_location(city: Any, state: Any, country: Any) -> str | None:
    parts = []
    for raw in (city, state, country):
        cleaned = _clean_text(raw)
        if cleaned and cleaned not in parts:
            parts.append(cleaned)
    if not parts:
        return None
    return _clean_text(", ".join(parts), max_length=255)


def map_hubspot_status(hs_lead_status: Any, lifecyclestage: Any) -> str:
    lifecycle_key = (_clean_text(lifecyclestage) or "").lower()
    lead_status_key = (_clean_text(hs_lead_status) or "").upper().replace(" ", "_")

    mapped = LEAD_STATUS_MAP.get(lead_status_key)
    if mapped in ALLOWED_STATUSES:
        return mapped
    mapped = LIFECYCLE_STATUS_MAP.get(lifecycle_key)
    if mapped in ALLOWED_STATUSES:
        return mapped
    return "NEW"


def _extract_association_id(
    record: dict[str, Any],
    association_name: str,
) -> str | None:
    associations = record.get("associations")
    if not isinstance(associations, dict):
        return None
    assoc_obj = associations.get(association_name)
    if not isinstance(assoc_obj, dict):
        return None
    results = assoc_obj.get("results")
    if not isinstance(results, list) or not results:
        return None
    first_assoc = results[0]
    if not isinstance(first_assoc, dict):
        return None
    return _clean_text(first_assoc.get("id"), max_length=64)


def _extract_associated_company_id(contact_obj: dict[str, Any]) -> str | None:
    return _extract_association_id(contact_obj, "companies")


def _split_name_fallbacks(
    first_raw: Any,
    last_raw: Any,
    email: str,
) -> tuple[str, str]:
    first_name = _clean_text(first_raw, max_length=100)
    last_name = _clean_text(last_raw, max_length=100)
    if not first_name and not last_name:
        local_part = email.split("@", 1)[0].strip() or "HubSpot"
        first_name = local_part[:100]
        last_name = "Not provided"
    elif not first_name:
        first_name = "Unknown"
    elif not last_name:
        last_name = "Not provided"
    return first_name, last_name


def _apply_company_sync_fields(
    company: Company,
    fields: dict[str, Any],
    hs_id: str,
    sync_time: datetime,
) -> bool:
    """Update an existing company safely without overwriting local SalesGenie data."""
    was_hubspot_linked = company.hubspot_id == hs_id
    changed = False

    if company.hubspot_id != hs_id:
        company.hubspot_id = hs_id
        changed = True

    hubspot_profile_fields = (
        "industry",
        "website",
        "location",
        "description",
        "phone",
        "employee_count",
        "company_size",
    )
    for field_name in hubspot_profile_fields:
        incoming = fields.get(field_name)
        if incoming is None:
            continue
        current = getattr(company, field_name)
        current_is_empty = current is None or (
            isinstance(current, str) and not current.strip()
        )
        if current_is_empty:
            setattr(company, field_name, incoming)
            changed = True
        elif was_hubspot_linked and current != incoming:
            setattr(company, field_name, incoming)
            changed = True

    if changed or company.hubspot_synced_at is None:
        company.hubspot_synced_at = sync_time
    return changed


def _apply_lead_sync_fields(
    lead: Lead,
    *,
    hs_id: str,
    first_name: str,
    last_name: str,
    phone: str | None,
    job_title: str | None,
    mapped_status: str,
    company: Company,
    has_explicit_company: bool,
    sync_time: datetime,
) -> bool:
    """Update an existing lead safely while preserving SalesGenie-owned fields."""
    was_hubspot_linked = lead.hubspot_id == hs_id
    changed = False

    if lead.hubspot_id != hs_id:
        lead.hubspot_id = hs_id
        changed = True

    if was_hubspot_linked:
        if first_name and first_name != "Unknown" and lead.first_name != first_name:
            lead.first_name = first_name
            changed = True
        if last_name and last_name != "Not provided" and lead.last_name != last_name:
            lead.last_name = last_name
            changed = True
        if phone and lead.phone != phone:
            lead.phone = phone
            changed = True
        if job_title and lead.job_title != job_title:
            lead.job_title = job_title
            changed = True
        if has_explicit_company and (
            lead.company_id != company.id or lead.company_name != company.company_name
        ):
            lead.company_id = company.id
            lead.company_name = company.company_name
            changed = True
        if (
            mapped_status in ALLOWED_STATUSES
            and mapped_status != "NEW"
            and lead.status != mapped_status
        ):
            lead.status = mapped_status
            changed = True
    else:
        if (not lead.last_name or lead.last_name == "Not provided") and last_name != "Not provided":
            lead.last_name = last_name
            changed = True
        if phone and not (lead.phone or "").strip():
            lead.phone = phone
            changed = True
        if job_title and not (lead.job_title or "").strip():
            lead.job_title = job_title
            changed = True
        if lead.company_id is None:
            lead.company_id = company.id
            lead.company_name = company.company_name
            changed = True

    if changed or lead.hubspot_synced_at is None:
        lead.hubspot_synced_at = sync_time
    return changed


def get_hubspot_status() -> HubSpotStatusResponse:
    token = _get_access_token()
    scopes_verified = {
        "account_info": False,
        "contacts_read": False,
        "companies_read": False,
    }
    portal_id: int | str | None = None
    account_type: str | None = None
    ui_domain: str | None = None

    with _build_session(token) as session:
        try:
            account_info = _hubspot_get(session, "/account-info/v3/details")
            scopes_verified["account_info"] = True
            portal_id = account_info.get("portalId")
            account_type = account_info.get("accountType")
            ui_domain = account_info.get("uiDomain")
        except HubSpotAPIError as account_error:
            account_err_msg = str(account_error)
        else:
            account_err_msg = ""

        contacts_err_msg = ""
        try:
            _hubspot_get(session, "/crm/v3/objects/contacts", params={"limit": 1})
            scopes_verified["contacts_read"] = True
        except HubSpotAPIError as error:
            contacts_err_msg = str(error)

        companies_err_msg = ""
        try:
            _hubspot_get(session, "/crm/v3/objects/companies", params={"limit": 1})
            scopes_verified["companies_read"] = True
        except HubSpotAPIError as error:
            companies_err_msg = str(error)

    if not any(scopes_verified.values()):
        raise HubSpotAPIError(
            account_err_msg or contacts_err_msg or companies_err_msg
        )

    if scopes_verified["contacts_read"] and scopes_verified["companies_read"]:
        message = "HubSpot connection and CRM read scopes are verified."
    else:
        missing = [
            scope for scope in ("contacts_read", "companies_read") if not scopes_verified[scope]
        ]
        message = (
            "HubSpot connected with partial read scopes; missing: "
            + ", ".join(missing)
            + "."
        )

    return HubSpotStatusResponse(
        configured=True,
        connected=True,
        portal_id=portal_id,
        account_type=account_type,
        ui_domain=ui_domain,
        scopes_verified=scopes_verified,
        message=message,
    )


def pull_hubspot_data(
    db: Session,
    *,
    user_id: str | None = None,
) -> HubSpotPullSyncResult:
    token = _get_access_token()
    with _build_session(token) as session:
        raw_companies = _fetch_all_objects(
            session,
            "companies",
            COMPANY_PROPERTIES,
        )
        raw_contacts = _fetch_all_objects(
            session,
            "contacts",
            CONTACT_PROPERTIES,
            associations="companies",
        )

    sync_time = datetime.now(timezone.utc).replace(tzinfo=None)
    issues: list[HubSpotSyncIssue] = []

    companies_created = 0
    companies_updated = 0
    companies_unchanged = 0
    companies_skipped = 0
    leads_created = 0
    leads_updated = 0
    leads_unchanged = 0
    leads_skipped = 0
    duplicate_count = 0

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

    companies_by_hs_id: dict[str, Company] = {}
    companies_by_name: dict[str, Company] = {
        company.company_name.strip().casefold(): company
        for company in db.query(Company).filter(company_user_filter).all()
    }
    for company in companies_by_name.values():
        if company.hubspot_id:
            companies_by_hs_id[company.hubspot_id] = company

    seen_company_hs_ids: set[str] = set()
    for raw_company in raw_companies:
        props = raw_company.get("properties")
        if not isinstance(props, dict):
            props = {}

        hs_id = _is_valid_hubspot_record_id(
            raw_company.get("id")
        ) or _is_valid_hubspot_record_id(props.get("hs_object_id"))
        company_name = _extract_hubspot_company_name(props)

        if not hs_id:
            companies_skipped += 1
            issues.append(
                HubSpotSyncIssue(
                    object_type="company",
                    hubspot_id=None,
                    identifier=company_name,
                    kind="skipped",
                    reason="HubSpot company record is missing a valid HubSpot ID.",
                )
            )
            continue

        if not company_name:
            companies_skipped += 1
            issues.append(
                HubSpotSyncIssue(
                    object_type="company",
                    hubspot_id=hs_id,
                    identifier=None,
                    kind="skipped",
                    reason="HubSpot company record is missing a name and domain/website.",
                )
            )
            continue

        if hs_id in seen_company_hs_ids:
            duplicate_count += 1
            companies_skipped += 1
            issues.append(
                HubSpotSyncIssue(
                    object_type="company",
                    hubspot_id=hs_id,
                    identifier=company_name,
                    kind="duplicate",
                    reason="Duplicate HubSpot company id returned in sync batch.",
                )
            )
            continue
        seen_company_hs_ids.add(hs_id)

        employee_count = _parse_employee_count(props.get("numberofemployees"))
        company_fields = {
            "industry": _clean_text(props.get("industry"), max_length=120),
            "website": _normalize_website(props.get("website"), props.get("domain")),
            "location": _format_location(
                props.get("city"),
                props.get("state"),
                props.get("country"),
            ),
            "description": _clean_text(props.get("description")),
            "phone": _clean_text(props.get("phone"), max_length=50),
            "employee_count": employee_count,
            "company_size": (
                employee_band(employee_count) if employee_count is not None else None
            ),
        }

        normalized_name = company_name.casefold()
        existing_company = companies_by_hs_id.get(hs_id) or companies_by_name.get(
            normalized_name
        )
        if (
            existing_company is not None
            and existing_company.hubspot_id
            and existing_company.hubspot_id != hs_id
        ):
            duplicate_count += 1
            companies_skipped += 1
            issues.append(
                HubSpotSyncIssue(
                    object_type="company",
                    hubspot_id=hs_id,
                    identifier=company_name,
                    kind="duplicate",
                    reason="Company name is already linked to another HubSpot company.",
                )
            )
            continue

        try:
            with db.begin_nested():
                if existing_company is None:
                    company = Company(
                        user_id=user_id,
                        company_name=company_name,
                        hubspot_id=hs_id,
                        hubspot_synced_at=sync_time,
                        **company_fields,
                    )
                    db.add(company)
                    db.flush()
                    companies_by_hs_id[hs_id] = company
                    companies_by_name[normalized_name] = company
                    companies_created += 1
                else:
                    if _apply_company_sync_fields(
                        existing_company,
                        company_fields,
                        hs_id,
                        sync_time,
                    ):
                        companies_updated += 1
                    else:
                        companies_unchanged += 1
                    db.flush()
                    companies_by_hs_id[hs_id] = existing_company
                    companies_by_name[
                        existing_company.company_name.strip().casefold()
                    ] = existing_company
        except IntegrityError:
            duplicate_count += 1
            companies_skipped += 1
            issues.append(
                HubSpotSyncIssue(
                    object_type="company",
                    hubspot_id=hs_id,
                    identifier=company_name,
                    kind="duplicate",
                    reason="Company conflicts with an existing company name in PostgreSQL.",
                )
            )

    seen_contact_emails: set[str] = set()
    seen_contact_hs_ids: set[str] = set()

    for raw_contact in raw_contacts:
        hs_id = _clean_text(raw_contact.get("id"), max_length=64)
        props = raw_contact.get("properties")
        if not isinstance(props, dict):
            props = {}

        raw_email = _clean_text(props.get("email"), max_length=255)
        email = _normalize_email(raw_email)
        if not hs_id or not email:
            leads_skipped += 1
            issues.append(
                HubSpotSyncIssue(
                    object_type="contact",
                    hubspot_id=hs_id,
                    identifier=raw_email,
                    kind="invalid" if raw_email else "skipped",
                    reason=(
                        "HubSpot contact email is invalid."
                        if raw_email
                        else "HubSpot contact is missing a valid email address."
                    ),
                )
            )
            continue

        if hs_id in seen_contact_hs_ids or email in seen_contact_emails:
            duplicate_count += 1
            leads_skipped += 1
            issues.append(
                HubSpotSyncIssue(
                    object_type="contact",
                    hubspot_id=hs_id,
                    identifier=email,
                    kind="duplicate",
                    reason="Duplicate contact email or HubSpot id in the fetched batch.",
                )
            )
            continue
        seen_contact_hs_ids.add(hs_id)
        seen_contact_emails.add(email)

        first_name, last_name = _split_name_fallbacks(
            props.get("firstname"),
            props.get("lastname"),
            email,
        )
        phone = _clean_text(props.get("phone"), max_length=50)
        job_title = _clean_text(props.get("jobtitle"), max_length=150)
        mapped_status = map_hubspot_status(
            props.get("hs_lead_status"),
            props.get("lifecyclestage"),
        )

        assoc_company_hs_id = _extract_associated_company_id(raw_contact)
        contact_company_name = _clean_text(props.get("company"), max_length=255)
        has_explicit_company = bool(assoc_company_hs_id or contact_company_name)

        try:
            with db.begin_nested():
                company: Company | None = None
                if assoc_company_hs_id:
                    company = companies_by_hs_id.get(assoc_company_hs_id)
                if company is None and contact_company_name:
                    normalized_cname = contact_company_name.casefold()
                    company = companies_by_name.get(normalized_cname)
                    if company is None:
                        company = get_or_create_company(
                            db,
                            contact_company_name,
                            user_id=user_id,
                        )
                        companies_by_name[normalized_cname] = company
                if company is None:
                    fallback_key = FALLBACK_COMPANY_NAME.casefold()
                    company = companies_by_name.get(fallback_key)
                    if company is None:
                        company = get_or_create_company(
                            db,
                            FALLBACK_COMPANY_NAME,
                            user_id=user_id,
                        )
                        companies_by_name[fallback_key] = company

                existing_lead = (
                    db.query(Lead)
                    .filter(lead_user_filter, Lead.hubspot_id == hs_id)
                    .first()
                    or db.query(Lead)
                    .filter(lead_user_filter, func.lower(Lead.email) == email)
                    .first()
                )
                if existing_lead is None:
                    lead = Lead(
                        user_id=user_id,
                        first_name=first_name,
                        last_name=last_name,
                        email=email,
                        phone=phone,
                        company_name=company.company_name,
                        company_id=company.id,
                        job_title=job_title,
                        status=mapped_status,
                        hubspot_id=hs_id,
                        hubspot_synced_at=sync_time,
                    )
                    db.add(lead)
                    db.flush()
                    leads_created += 1
                else:
                    if _apply_lead_sync_fields(
                        existing_lead,
                        hs_id=hs_id,
                        first_name=first_name,
                        last_name=last_name,
                        phone=phone,
                        job_title=job_title,
                        mapped_status=mapped_status,
                        company=company,
                        has_explicit_company=has_explicit_company,
                        sync_time=sync_time,
                    ):
                        leads_updated += 1
                    else:
                        leads_unchanged += 1
                    db.flush()
        except IntegrityError:
            duplicate_count += 1
            leads_skipped += 1
            issues.append(
                HubSpotSyncIssue(
                    object_type="contact",
                    hubspot_id=hs_id,
                    identifier=email,
                    kind="duplicate",
                    reason="Lead email conflicts with an existing record in PostgreSQL.",
                )
            )

    if companies_created or companies_updated or leads_created or leads_updated:
        add_notification(
            db,
            user_id=user_id,
            event_type="HUBSPOT_SYNC_COMPLETED",
            title="HubSpot pull sync completed",
            message=(
                f"Synced {companies_created} new and {companies_updated} updated companies; "
                f"{leads_created} new and {leads_updated} updated leads from HubSpot."
            ),
            related_type="hubspot",
        )

    try:
        db.commit()
    except SQLAlchemyError as error:
        db.rollback()
        raise HubSpotDatabaseError(
            "Unable to save synchronized HubSpot records."
        ) from error

    return HubSpotPullSyncResult(
        companies_fetched=len(raw_companies),
        companies_created=companies_created,
        companies_updated=companies_updated,
        companies_unchanged=companies_unchanged,
        companies_skipped=companies_skipped,
        contacts_fetched=len(raw_contacts),
        leads_created=leads_created,
        leads_updated=leads_updated,
        leads_unchanged=leads_unchanged,
        leads_skipped=leads_skipped,
        duplicate_count=duplicate_count,
        issues=issues,
        synced_at=datetime.now(timezone.utc),
    )


def _clean_engagement_text(value: Any) -> str | None:
    text = _clean_text(value)
    if not text:
        return None
    if "<" in text and ">" in text:
        text = re.sub(r"(?i)<br\s*/?>", "\n", text)
        text = re.sub(r"(?i)</(p|div|li|tr|h[1-6])>", "\n", text)
        text = re.sub(r"<[^>]+>", "", text)
        text = html.unescape(text)
    lines = [line.strip() for line in text.splitlines()]
    cleaned = "\n".join(line for line in lines if line).strip()
    return cleaned or None


def _parse_hubspot_datetime(raw_value: Any) -> datetime | None:
    text = _clean_text(raw_value)
    if not text:
        return None
    if text.isdigit():
        try:
            millis = int(text)
            return datetime.fromtimestamp(millis / 1000.0, tz=timezone.utc)
        except (ValueError, OSError):
            return None
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _to_naive_utc(value: datetime) -> datetime:
    if value.tzinfo is not None:
        return value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def _same_timestamp(first: datetime | None, second: datetime | None) -> bool:
    if first is None and second is None:
        return True
    if first is None or second is None:
        return False
    return _to_naive_utc(first) == _to_naive_utc(second)


def _extract_engagement_fields(
    issue_type: str,
    props: dict[str, Any],
) -> tuple[str, str | None, datetime | None]:
    if issue_type == "meeting":
        title = _clean_text(props.get("hs_meeting_title"), max_length=255) or "HubSpot Meeting"
        parts = [
            _clean_engagement_text(props.get("hs_meeting_body")),
            _clean_engagement_text(props.get("hs_internal_meeting_notes")),
        ]
        transcript_text = "\n\n".join(part for part in parts if part) or None
        meeting_date = _parse_hubspot_datetime(
            props.get("hs_meeting_start_time")
            or props.get("hs_timestamp")
            or props.get("hs_createdate")
        )
        return title, transcript_text, meeting_date

    if issue_type == "call":
        title = _clean_text(props.get("hs_call_title"), max_length=255) or "HubSpot Call"
        parts = [
            _clean_engagement_text(props.get("hs_call_body")),
            _clean_engagement_text(props.get("hs_call_summary")),
        ]
        transcript_text = "\n\n".join(part for part in parts if part) or None
        meeting_date = _parse_hubspot_datetime(
            props.get("hs_timestamp") or props.get("hs_createdate")
        )
        return title, transcript_text, meeting_date

    transcript_text = _clean_engagement_text(props.get("hs_note_body"))
    first_line = transcript_text.splitlines()[0].strip() if transcript_text else ""
    title = _clean_text(first_line, max_length=120) or "HubSpot Note"
    meeting_date = _parse_hubspot_datetime(
        props.get("hs_timestamp") or props.get("hs_createdate")
    )
    return title, transcript_text, meeting_date


def _apply_engagement_sync_fields(
    conversation: Conversation,
    *,
    title: str,
    source_type: str,
    transcript_text: str,
    meeting_date: datetime | None,
    lead_id: str | None,
    company_id: str | None,
) -> bool:
    """Update HubSpot-sourced engagement fields while preserving AI summary/intelligence."""
    changed = False
    if conversation.title != title:
        conversation.title = title
        changed = True
    if conversation.source_type != source_type:
        conversation.source_type = source_type
        changed = True
    if conversation.transcript_text != transcript_text:
        conversation.transcript_text = transcript_text
        changed = True
    if meeting_date is not None and not _same_timestamp(
        conversation.meeting_date, meeting_date
    ):
        conversation.meeting_date = meeting_date
        changed = True
    if lead_id is not None and conversation.lead_id != lead_id:
        conversation.lead_id = lead_id
        changed = True
    if company_id is not None and conversation.company_id != company_id:
        conversation.company_id = company_id
        changed = True
    return changed


def pull_hubspot_engagements(
    db: Session,
    *,
    user_id: str | None = None,
) -> HubSpotEngagementPullResult:
    token = _get_access_token()
    engagement_specs = (
        ("meetings", "hubspot_meeting", "meeting", MEETING_PROPERTIES),
        ("calls", "hubspot_call", "call", CALL_PROPERTIES),
        ("notes", "hubspot_note", "note", NOTE_PROPERTIES),
    )

    fetched_batches: list[tuple[str, str, str, list[dict[str, Any]]]] = []
    with _build_session(token) as session:
        for endpoint_name, source_type, issue_type, properties in engagement_specs:
            items = _fetch_all_objects(
                session,
                endpoint_name,
                properties,
                associations="contacts,companies",
            )
            fetched_batches.append((endpoint_name, source_type, issue_type, items))

    lead_user_filter = (
        Lead.user_id == user_id
        if user_id is not None
        else Lead.user_id.is_(None)
    )
    company_user_filter = (
        Company.user_id == user_id
        if user_id is not None
        else Company.user_id.is_(None)
    )
    conv_user_filter = (
        Conversation.user_id == user_id
        if user_id is not None
        else Conversation.user_id.is_(None)
    )

    leads_by_hs_id = {
        lead.hubspot_id: lead
        for lead in db.query(Lead)
        .filter(lead_user_filter, Lead.hubspot_id.isnot(None))
        .all()
        if lead.hubspot_id
    }
    companies_by_hs_id = {
        company.hubspot_id: company
        for company in db.query(Company)
        .filter(company_user_filter, Company.hubspot_id.isnot(None))
        .all()
        if company.hubspot_id
    }
    conversations_by_hs_id = {
        conv.hubspot_engagement_id: conv
        for conv in db.query(Conversation)
        .filter(conv_user_filter, Conversation.hubspot_engagement_id.isnot(None))
        .all()
        if conv.hubspot_engagement_id
    }

    counts_by_endpoint = {name: len(items) for name, _, _, items in fetched_batches}
    conversations_created = 0
    conversations_updated = 0
    conversations_unchanged = 0
    conversations_skipped = 0
    issues: list[HubSpotSyncIssue] = []
    seen_engagement_ids: set[str] = set()

    for _, source_type, issue_type, items in fetched_batches:
        for item in items:
            hs_id = _clean_text(item.get("id"), max_length=64)
            props = item.get("properties")
            if not isinstance(props, dict):
                props = {}

            title, transcript_text, meeting_date = _extract_engagement_fields(
                issue_type, props
            )
            if not hs_id:
                conversations_skipped += 1
                issues.append(
                    HubSpotSyncIssue(
                        object_type=issue_type,  # type: ignore[arg-type]
                        hubspot_id=None,
                        identifier=title,
                        kind="skipped",
                        reason="HubSpot engagement is missing an id.",
                    )
                )
                continue

            if hs_id in seen_engagement_ids:
                conversations_skipped += 1
                issues.append(
                    HubSpotSyncIssue(
                        object_type=issue_type,  # type: ignore[arg-type]
                        hubspot_id=hs_id,
                        identifier=title,
                        kind="duplicate",
                        reason="Duplicate HubSpot engagement id in fetched batch.",
                    )
                )
                continue
            seen_engagement_ids.add(hs_id)

            if not transcript_text:
                conversations_skipped += 1
                issues.append(
                    HubSpotSyncIssue(
                        object_type=issue_type,  # type: ignore[arg-type]
                        hubspot_id=hs_id,
                        identifier=title,
                        kind="skipped",
                        reason="HubSpot engagement has empty or missing body text.",
                    )
                )
                continue

            assoc_contact_hs_id = _extract_association_id(item, "contacts")
            assoc_company_hs_id = _extract_association_id(item, "companies")
            linked_lead = (
                leads_by_hs_id.get(assoc_contact_hs_id)
                if assoc_contact_hs_id
                else None
            )
            linked_company = (
                companies_by_hs_id.get(assoc_company_hs_id)
                if assoc_company_hs_id
                else None
            )
            resolved_lead_id = linked_lead.id if linked_lead is not None else None
            resolved_company_id = (
                linked_company.id
                if linked_company is not None
                else (linked_lead.company_id if linked_lead is not None else None)
            )

            existing_conv = conversations_by_hs_id.get(hs_id)
            if linked_lead is not None and meeting_date is not None:
                meeting_naive = _to_naive_utc(meeting_date)
                created_naive = (
                    _to_naive_utc(linked_lead.created_at)
                    if linked_lead.created_at is not None
                    else None
                )
                if created_naive is None or meeting_naive >= created_naive:
                    existing_first = (
                        _to_naive_utc(linked_lead.first_response_at)
                        if linked_lead.first_response_at is not None
                        else None
                    )
                    if existing_first is None or meeting_naive < existing_first:
                        linked_lead.first_response_at = meeting_naive
            try:
                with db.begin_nested():
                    if existing_conv is None:
                        conversation = Conversation(
                            user_id=user_id,
                            lead_id=resolved_lead_id,
                            company_id=resolved_company_id,
                            title=title,
                            source_type=source_type,
                            hubspot_engagement_id=hs_id,
                            transcript_text=transcript_text,
                            meeting_date=meeting_date,
                        )
                        db.add(conversation)
                        db.flush()
                        conversations_by_hs_id[hs_id] = conversation
                        conversations_created += 1
                    else:
                        if _apply_engagement_sync_fields(
                            existing_conv,
                            title=title,
                            source_type=source_type,
                            transcript_text=transcript_text,
                            meeting_date=meeting_date,
                            lead_id=resolved_lead_id,
                            company_id=resolved_company_id,
                        ):
                            conversations_updated += 1
                        else:
                            conversations_unchanged += 1
                        db.flush()
            except IntegrityError:
                conversations_skipped += 1
                issues.append(
                    HubSpotSyncIssue(
                        object_type=issue_type,  # type: ignore[arg-type]
                        hubspot_id=hs_id,
                        identifier=title,
                        kind="error",
                        reason="Database integrity constraint prevented saving engagement.",
                    )
                )

    if conversations_created or conversations_updated:
        add_notification(
            db,
            user_id=user_id,
            event_type="HUBSPOT_ENGAGEMENTS_SYNCED",
            title="HubSpot engagements synced",
            message=(
                f"Imported {conversations_created} new and updated "
                f"{conversations_updated} existing HubSpot engagements."
            ),
            related_type="hubspot",
        )

    try:
        db.commit()
    except SQLAlchemyError as error:
        db.rollback()
        raise HubSpotDatabaseError(
            "Unable to save synchronized HubSpot engagements."
        ) from error

    return HubSpotEngagementPullResult(
        meetings_fetched=counts_by_endpoint.get("meetings", 0),
        calls_fetched=counts_by_endpoint.get("calls", 0),
        notes_fetched=counts_by_endpoint.get("notes", 0),
        conversations_created=conversations_created,
        conversations_updated=conversations_updated,
        conversations_unchanged=conversations_unchanged,
        conversations_skipped=conversations_skipped,
        issues=issues,
        synced_at=datetime.now(timezone.utc),
    )


def _is_valid_hubspot_record_id(
    value: Any,
    *,
    disallowed_name: str | None = None,
) -> str | None:
    candidate = _clean_text(value, max_length=64)
    if not candidate:
        return None
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", candidate):
        return None
    if (
        disallowed_name
        and not candidate.isdigit()
        and candidate.casefold() == disallowed_name.strip().casefold()
    ):
        return None
    return candidate


def _find_hubspot_contact_id_by_email(
    session: requests.Session,
    email: str,
) -> str | None:
    payload = _hubspot_post(
        session,
        "/crm/v3/objects/contacts/search",
        {
            "filterGroups": [
                {
                    "filters": [
                        {
                            "propertyName": "email",
                            "operator": "EQ",
                            "value": email,
                        }
                    ]
                }
            ],
            "properties": ["email"],
            "limit": 1,
        },
    )
    results = payload.get("results")
    if isinstance(results, list) and results:
        first = results[0]
        if isinstance(first, dict):
            return _is_valid_hubspot_record_id(first.get("id"))
    return None


def _find_hubspot_company_id_by_name(
    session: requests.Session,
    company_name: str,
) -> str | None:
    cleaned_name = _clean_text(company_name, max_length=255)
    if not cleaned_name:
        return None
    payload = _hubspot_post(
        session,
        "/crm/v3/objects/companies/search",
        {
            "filterGroups": [
                {
                    "filters": [
                        {
                            "propertyName": "name",
                            "operator": "EQ",
                            "value": cleaned_name,
                        }
                    ]
                }
            ],
            "properties": ["name"],
            "limit": 1,
        },
    )
    results = payload.get("results")
    if not isinstance(results, list) or not results:
        return None
    first = results[0]
    if not isinstance(first, dict):
        return None
    props = first.get("properties")
    if not isinstance(props, dict) or not _clean_text(props.get("name"), max_length=255):
        return None
    return _is_valid_hubspot_record_id(
        first.get("id"),
        disallowed_name=cleaned_name,
    )


def _associate_contact_with_company(
    session: requests.Session,
    hs_contact_id: str,
    hs_company_id: str,
    company_name: str | None = None,
) -> None:
    valid_contact_id = _is_valid_hubspot_record_id(hs_contact_id)
    valid_company_id = _is_valid_hubspot_record_id(
        hs_company_id,
        disallowed_name=company_name,
    )
    if not valid_contact_id or not valid_company_id:
        raise HubSpotAPIError(
            "Cannot create company association without valid HubSpot record IDs."
        )
    _hubspot_put(
        session,
        f"/crm/v4/objects/contacts/{valid_contact_id}/associations/default/companies/{valid_company_id}",
    )


def _hubspot_contact_properties(lead: Lead, normalized_email: str) -> dict[str, str]:
    properties: dict[str, str] = {
        "email": normalized_email,
        "firstname": lead.first_name.strip(),
        "lastname": lead.last_name.strip(),
    }
    if lead.company_name and lead.company_name.strip():
        properties["company"] = lead.company_name.strip()
    if lead.phone and lead.phone.strip():
        properties["phone"] = lead.phone.strip()
    if lead.job_title and lead.job_title.strip():
        properties["jobtitle"] = lead.job_title.strip()
    return properties


def sync_created_lead_to_hubspot(db: Session, lead: Lead) -> dict[str, Any]:
    """Push a newly saved local Lead to HubSpot and safely associate its company."""
    try:
        token = _get_access_token()
    except HubSpotConfigurationError:
        return {
            "hubspot_synced": False,
            "hubspot_sync_status": "skipped",
            "hubspot_sync_error": None,
            "hubspot_sync_warning": None,
        }

    normalized_email = _normalize_email(lead.email)
    if not normalized_email:
        return {
            "hubspot_synced": False,
            "hubspot_sync_status": "failed",
            "hubspot_sync_error": "Lead email is not valid for HubSpot sync.",
            "hubspot_sync_warning": None,
        }

    company_name = _clean_text(lead.company_name, max_length=255)
    company_user_filter = (
        Company.user_id == lead.user_id
        if lead.user_id is not None
        else Company.user_id.is_(None)
    )
    local_company = (
        db.query(Company)
        .filter(company_user_filter, Company.id == lead.company_id)
        .first()
        if lead.company_id
        else None
    )
    sync_time = datetime.now(timezone.utc).replace(tzinfo=None)

    with _build_session(token) as session:
        # Step 1: Create or link the HubSpot contact independently first.
        try:
            existing_hs_id = _find_hubspot_contact_id_by_email(
                session, normalized_email
            )
            if existing_hs_id:
                hs_contact_id = existing_hs_id
                sync_status = "linked"
            else:
                properties = _hubspot_contact_properties(lead, normalized_email)
                try:
                    created = _hubspot_post(
                        session,
                        "/crm/v3/objects/contacts",
                        {"properties": properties},
                    )
                    hs_contact_id = _is_valid_hubspot_record_id(created.get("id"))
                    if not hs_contact_id:
                        raise HubSpotAPIError(
                            "HubSpot created the contact without returning a valid ID."
                        )
                    sync_status = "synced"
                except HubSpotAPIError as create_error:
                    if "already exists" in str(create_error).lower():
                        existing_after_conflict = _find_hubspot_contact_id_by_email(
                            session, normalized_email
                        )
                        if existing_after_conflict:
                            hs_contact_id = existing_after_conflict
                            sync_status = "linked"
                        else:
                            raise
                    else:
                        raise
        except HubSpotAPIError as error:
            return {
                "hubspot_synced": False,
                "hubspot_sync_status": "failed",
                "hubspot_sync_error": str(error),
                "hubspot_sync_warning": None,
            }

        # Persist contact HubSpot ID before attempting optional company association.
        lead.hubspot_id = hs_contact_id
        lead.hubspot_synced_at = sync_time
        try:
            db.commit()
            db.refresh(lead)
        except SQLAlchemyError:
            db.rollback()
            db.refresh(lead)
            return {
                "hubspot_synced": False,
                "hubspot_sync_status": "failed",
                "hubspot_sync_error": (
                    "HubSpot contact was found or created, but saving its HubSpot ID locally failed."
                ),
                "hubspot_sync_warning": None,
            }

        # Step 2: Resolve valid HubSpot company ID and associate safely without failing contact sync.
        company_warning: str | None = None
        if company_name or local_company is not None:
            try:
                hs_company_id = (
                    _is_valid_hubspot_record_id(
                        local_company.hubspot_id,
                        disallowed_name=company_name,
                    )
                    if local_company is not None
                    else None
                )
                if not hs_company_id and company_name:
                    hs_company_id = _find_hubspot_company_id_by_name(
                        session, company_name
                    )
                    if (
                        hs_company_id
                        and local_company is not None
                        and not local_company.hubspot_id
                    ):
                        local_company.hubspot_id = hs_company_id
                        local_company.hubspot_synced_at = sync_time
                        try:
                            db.commit()
                        except SQLAlchemyError:
                            db.rollback()

                if hs_company_id:
                    _associate_contact_with_company(
                        session,
                        hs_contact_id,
                        hs_company_id,
                        company_name=company_name,
                    )
                else:
                    label = company_name or "this lead"
                    company_warning = (
                        f"Contact synced to HubSpot, but no valid HubSpot company record "
                        f"with an ID was found for '{label}'; company association was skipped."
                    )
            except HubSpotAPIError as assoc_error:
                company_warning = (
                    f"Contact synced to HubSpot, but company association could not be completed: {assoc_error}"
                )

    return {
        "hubspot_synced": True,
        "hubspot_sync_status": sync_status,
        "hubspot_sync_error": None,
        "hubspot_sync_warning": company_warning,
    }
