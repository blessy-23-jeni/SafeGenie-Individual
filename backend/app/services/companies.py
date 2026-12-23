import re
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.company import Company
from app.models.lead import Lead
from app.services.notifications import add_notification


class CompanyContactConflict(ValueError):
    pass


def employee_band(employee_count: int) -> str:
    if employee_count <= 10:
        return "1-10"
    if employee_count <= 50:
        return "11-50"
    if employee_count <= 200:
        return "51-200"
    if employee_count <= 500:
        return "201-500"
    if employee_count <= 1000:
        return "501-1000"
    return "1001+"


_employee_band = employee_band


def company_data_from_values(values: dict[str, str]) -> dict[str, Any]:
    normalized = {
        re.sub(r"[^a-z0-9]", "", key.casefold()): value.strip()
        for key, value in values.items()
    }

    def pick(*keys: str) -> str | None:
        for key in keys:
            value = normalized.get(key, "")
            if value:
                return value
        return None

    employee_count = pick("employeecount", "employees", "headcount")
    return {
        "industry": pick("industry", "sector"),
        "website": pick("website", "companywebsite", "url"),
        "company_size": pick("companysize", "size"),
        "location": pick("location", "country", "city"),
        "description": pick("description", "companydescription", "overview"),
        "business_needs": pick("businessneeds", "needs", "requirements"),
        "contact_person": pick("contactperson", "primarycontact"),
        "email": pick("companyemail", "contactemail", "primarycontactemail"),
        "phone": pick("companyphone", "contactphone"),
        "employee_count": employee_count,
        "technologies": pick("technologies", "technology", "techstack"),
        "status": pick("companystatus"),
    }


def get_or_create_company(
    db: Session,
    company_name: str,
    values: dict[str, str | None] | None = None,
    *,
    user_id: str | None = None,
) -> Company:
    user_filter = (
        Company.user_id == user_id
        if user_id is not None
        else Company.user_id.is_(None)
    )
    company = (
        db.query(Company)
        .filter(
            user_filter,
            func.lower(Company.company_name) == company_name.strip().lower(),
        )
        .first()
    )
    fields = values or {}
    if company is None:
        company = Company(user_id=user_id, company_name=company_name.strip(), **fields)
        db.add(company)
        db.flush()
        add_notification(
            db,
            user_id=user_id,
            event_type="COMPANY_CREATED",
            title="Company created",
            message=f"{company.company_name} was added to the company directory.",
            related_type="company",
            related_id=company.id,
        )
    else:
        for key, value in fields.items():
            if value is not None and getattr(company, key) is None:
                setattr(company, key, value)
    return company


def company_model_data(company_data: Any) -> dict[str, Any]:
    data = company_data.model_dump()
    if data.get("website") is not None:
        data["website"] = str(data["website"])
    if data.get("email") is not None:
        data["email"] = str(data["email"]).strip().casefold()
    if data.get("employee_count") is not None and not data.get("company_size"):
        data["company_size"] = _employee_band(data["employee_count"])
    return data


def upsert_primary_contact(db: Session, company: Company) -> str | None:
    if not company.contact_person or not company.email:
        return None

    email = company.email.strip().casefold()
    lead_user_filter = (
        Lead.user_id == company.user_id
        if company.user_id is not None
        else Lead.user_id.is_(None)
    )
    contact = (
        db.query(Lead)
        .filter(lead_user_filter, func.lower(Lead.email) == email)
        .first()
    )
    if contact is not None:
        linked_to_same_company = (
            contact.company_id == company.id
            or contact.company_name.casefold() == company.company_name.casefold()
        )
        if not linked_to_same_company:
            raise CompanyContactConflict(
                "The contact email is already associated with a different company."
            )
        first_name, last_name = _split_contact_name(company.contact_person)
        changed = any(
            (
                contact.first_name != first_name,
                contact.last_name != last_name,
                contact.company_name != company.company_name,
                contact.company_id != company.id,
                contact.phone != company.phone,
            )
        )
        if changed:
            contact.first_name = first_name
            contact.last_name = last_name
            contact.company_name = company.company_name
            contact.company_id = company.id
            contact.phone = company.phone
            add_notification(
                db,
                user_id=company.user_id,
                event_type="LEAD_UPDATED",
                title="Company contact updated",
                message=f"{company.contact_person}'s contact record was updated.",
                related_type="lead",
                related_id=contact.id,
            )
        return "updated"

    first_name, last_name = _split_contact_name(company.contact_person)
    contact = Lead(
        user_id=company.user_id,
        first_name=first_name,
        last_name=last_name,
        email=email,
        phone=company.phone,
        company_name=company.company_name,
        company_id=company.id,
        status="NEW",
    )
    db.add(contact)
    db.flush()
    add_notification(
        db,
        user_id=company.user_id,
        event_type="LEAD_ADDED",
        title="Company contact added",
        message=f"{company.contact_person} was added as a lead for {company.company_name}.",
        related_type="lead",
        related_id=contact.id,
    )
    return "created"


def _split_contact_name(contact_person: str) -> tuple[str, str]:
    parts = contact_person.strip().split()
    return parts[0], " ".join(parts[1:]) if len(parts) > 1 else "Not provided"
