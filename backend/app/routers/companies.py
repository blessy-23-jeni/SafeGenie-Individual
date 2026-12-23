from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.database.connection import get_db
from app.models.company import Company
from app.models.lead import Lead
from app.models.user import User
from app.schemas.company import (
    CompanyCreate,
    CompanyImportPreview,
    CompanyImportResult,
    CompanyResponse,
    CompanyUpdate,
)
from app.schemas.lead import LeadResponse
from app.services.companies import (
    CompanyContactConflict,
    company_model_data,
    upsert_primary_contact,
)
from app.services.company_import import (
    CompanyImportError,
    inspect_company_dataset,
    parse_company_dataset,
)
from app.services.notifications import add_notification

router = APIRouter(
    prefix="/api/companies",
    tags=["Companies"],
    dependencies=[Depends(get_current_user)],
)


def _company_response(company: Company, lead_count: int = 0) -> dict[str, Any]:
    return {
        "id": company.id,
        "company_name": company.company_name,
        "industry": company.industry,
        "website": company.website,
        "company_size": company.company_size,
        "location": company.location,
        "description": company.description,
        "business_needs": company.business_needs,
        "contact_person": company.contact_person,
        "email": company.email,
        "phone": company.phone,
        "employee_count": company.employee_count,
        "technologies": company.technologies,
        "status": company.status,
        "hubspot_id": company.hubspot_id,
        "hubspot_synced_at": company.hubspot_synced_at,
        "created_at": company.created_at,
        "lead_count": lead_count,
    }


@router.get("/", response_model=list[CompanyResponse])
def get_companies(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = (
        db.query(Company, func.count(Lead.id))
        .outerjoin(
            Lead,
            (Lead.company_id == Company.id) & (Lead.user_id == current_user.id),
        )
        .filter(Company.user_id == current_user.id)
        .group_by(Company.id)
        .order_by(func.lower(Company.company_name))
        .all()
    )
    return [_company_response(company, count) for company, count in rows]


@router.get("/{company_id}", response_model=CompanyResponse)
def get_company(
    company_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = (
        db.query(Company, func.count(Lead.id))
        .outerjoin(
            Lead,
            (Lead.company_id == Company.id) & (Lead.user_id == current_user.id),
        )
        .filter(Company.id == company_id, Company.user_id == current_user.id)
        .group_by(Company.id)
        .first()
    )
    if result is None:
        raise HTTPException(status_code=404, detail="Company not found.")
    company, lead_count = result
    return _company_response(company, lead_count)


@router.get("/{company_id}/leads", response_model=list[LeadResponse])
def get_company_leads(
    company_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if (
        db.query(Company.id)
        .filter(Company.id == company_id, Company.user_id == current_user.id)
        .first()
        is None
    ):
        raise HTTPException(status_code=404, detail="Company not found.")
    return (
        db.query(Lead)
        .filter(Lead.company_id == company_id, Lead.user_id == current_user.id)
        .order_by(Lead.created_at.desc())
        .all()
    )


@router.post("/", response_model=CompanyResponse, status_code=201)
def create_company(
    company_data: CompanyCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    normalized_name = company_data.company_name.casefold()
    if (
        db.query(Company.id)
        .filter(
            Company.user_id == current_user.id,
            func.lower(Company.company_name) == normalized_name,
        )
        .first()
        is not None
    ):
        raise HTTPException(status_code=409, detail="A company with this name exists.")
    company = Company(
        user_id=current_user.id,
        **company_model_data(company_data),
    )
    db.add(company)
    try:
        db.flush()
        upsert_primary_contact(db, company)
        add_notification(
            db,
            user_id=current_user.id,
            event_type="COMPANY_CREATED",
            title="Company created",
            message=f"{company_data.company_name} was added to the company directory.",
            related_type="company",
            related_id=company.id,
        )
        db.commit()
        db.refresh(company)
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="A company with this name exists.",
        ) from error
    except CompanyContactConflict as error:
        db.rollback()
        raise HTTPException(status_code=409, detail=str(error)) from error
    lead_count = (
        db.query(func.count(Lead.id))
        .filter(Lead.company_id == company.id, Lead.user_id == current_user.id)
        .scalar()
        or 0
    )
    return _company_response(company, lead_count)


@router.patch("/{company_id}", response_model=CompanyResponse)
def update_company(
    company_id: str,
    company_data: CompanyUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    company = (
        db.query(Company)
        .filter(Company.id == company_id, Company.user_id == current_user.id)
        .first()
    )
    if company is None:
        raise HTTPException(status_code=404, detail="Company not found.")
    update_data = company_data.model_dump(exclude_unset=True)
    if "website" in update_data and update_data["website"] is not None:
        update_data["website"] = str(update_data["website"])
    if "company_name" in update_data and update_data["company_name"] is not None:
        conflict = (
            db.query(Company.id)
            .filter(
                Company.user_id == current_user.id,
                func.lower(Company.company_name)
                == update_data["company_name"].casefold(),
                Company.id != company.id,
            )
            .first()
        )
        if conflict is not None:
            raise HTTPException(
                status_code=409,
                detail="A company with this name exists.",
            )
    for key, value in update_data.items():
        if key == "email" and value is not None:
            value = str(value).strip().casefold()
        elif key == "website" and value is not None:
            value = str(value)
        setattr(company, key, value)
    if "company_name" in update_data and update_data["company_name"] is not None:
        db.query(Lead).filter(
            Lead.company_id == company.id,
            Lead.user_id == current_user.id,
        ).update(
            {Lead.company_name: update_data["company_name"]},
            synchronize_session=False,
        )
    try:
        if {"contact_person", "email", "phone"} & update_data.keys():
            upsert_primary_contact(db, company)
        db.commit()
        db.refresh(company)
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="A company with this name exists.",
        ) from error
    except CompanyContactConflict as error:
        db.rollback()
        raise HTTPException(status_code=409, detail=str(error)) from error
    lead_count = (
        db.query(func.count(Lead.id))
        .filter(Lead.company_id == company.id, Lead.user_id == current_user.id)
        .scalar()
        or 0
    )
    return _company_response(company, lead_count)


@router.post("/bulk-import/preview", response_model=CompanyImportPreview)
async def preview_companies(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Choose a CSV file.")
    content = await file.read(5 * 1024 * 1024 + 1)
    try:
        dataset = parse_company_dataset(file.filename, content)
        result, _ = inspect_company_dataset(db, dataset, user_id=current_user.id)
    except CompanyImportError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    return result


@router.post("/bulk-import", response_model=CompanyImportResult)
async def import_companies(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Choose a CSV file.")
    content = await file.read(5 * 1024 * 1024 + 1)
    try:
        dataset = parse_company_dataset(file.filename, content)
        result, valid_rows = inspect_company_dataset(
            db,
            dataset,
            user_id=current_user.id,
        )
    except CompanyImportError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error

    existing_names = result.pop("existing_names")
    result.pop("existing_contacts")
    result.pop("existing_company_contacts")
    successful_count = 0
    updated_count = 0
    contacts_created = 0
    contacts_updated = 0
    for row in valid_rows:
        company_data = company_model_data(row.company)
        normalized = row.company.company_name.casefold()
        company = existing_names.get(normalized)
        if company is None:
            company = Company(user_id=current_user.id, **company_data)
            db.add(company)
            db.flush()
            existing_names[normalized] = company
            successful_count += 1
            add_notification(
                db,
                user_id=current_user.id,
                event_type="COMPANY_CREATED",
                title="Company created",
                message=f"{company.company_name} was added from a dataset.",
                related_type="company",
                related_id=company.id,
            )
        else:
            for key, value in company_data.items():
                if key != "company_name" and value is not None:
                    setattr(company, key, value)
            updated_count += 1
        try:
            contact_result = upsert_primary_contact(db, company)
        except CompanyContactConflict as error:
            db.rollback()
            raise HTTPException(status_code=409, detail=str(error)) from error
        if contact_result == "created":
            contacts_created += 1
        elif contact_result == "updated":
            contacts_updated += 1

    if successful_count or updated_count:
        add_notification(
            db,
            user_id=current_user.id,
            event_type="DATASET_IMPORTED",
            title="Company dataset imported",
            message=(
                f"{successful_count} companies added and {updated_count} existing "
                "profiles updated."
            ),
            related_type="dataset",
        )
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="A company was added concurrently; preview and import again.",
        ) from error
    return {
        "filename": result["filename"],
        "total_rows": result["total_rows"],
        "successful_count": successful_count,
        "updated_count": updated_count,
        "failed_count": result["failed_count"],
        "duplicate_count": result["duplicate_count"],
        "skipped_count": result["skipped_count"],
        "contacts_created": contacts_created,
        "contacts_updated": contacts_updated,
        "issues": result["issues"],
    }
