
from datetime import datetime
from typing import Any

from sqlalchemy import func, insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from app.core.security import get_current_user
from app.database.connection import get_db
from app.models.lead import Lead
from app.models.company import Company
from app.models.user import User
from app.schemas.company import CompanyCreate
from app.schemas.lead import LeadCreate, LeadUpdate, LeadResponse
from app.schemas.lead_import import LeadImportPreview, LeadImportResult
from app.services.lead_import import (
    ALLOWED_STATUSES,
    MAX_UPLOAD_BYTES,
    LeadImportError,
    SourceRow,
    inspect_lead_dataset,
    parse_column_mapping,
    parse_lead_dataset,
)
from app.services.companies import (
    company_data_from_values,
    get_or_create_company,
)
from app.services.hubspot import sync_created_lead_to_hubspot
from app.services.notifications import add_notification

router = APIRouter(
    prefix="/api/leads",
    tags=["Lead Management"],
    dependencies=[Depends(get_current_user)],
)

ENGAGED_RESPONSE_STATUSES = {
    "CONTACTED",
    "QUALIFIED",
    "PROPOSAL",
    "NEGOTIATION",
    "CONVERTED",
}


def _normalize_lead_status(status_value: str) -> str:
    normalized = status_value.strip().upper()
    if normalized not in ALLOWED_STATUSES:
        raise HTTPException(
            status_code=422,
            detail=(
                "Status must be one of NEW, CONTACTED, QUALIFIED, "
                "PROPOSAL, NEGOTIATION, or CONVERTED."
            ),
        )
    return normalized


async def _read_import_file(file: UploadFile) -> bytes:
    if not file.filename:
        raise HTTPException(status_code=400, detail="Choose a CSV or .xlsx file.")
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="Files may not exceed 5 MB.")
    return content


def _inspect_upload(
    filename: str,
    content: bytes,
    raw_mapping: str,
    db: Session,
    user_id: str,
) -> tuple[dict[str, Any], list[tuple[SourceRow, LeadCreate]]]:
    try:
        dataset = parse_lead_dataset(filename, content)
        mapping = parse_column_mapping(raw_mapping, dataset.columns)
    except LeadImportError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    result = inspect_lead_dataset(db, dataset, mapping, user_id=user_id)
    valid_records = result.pop("valid_records")
    return result, valid_records


@router.post("/bulk-import/preview", response_model=LeadImportPreview)
async def preview_bulk_import(
    file: UploadFile = File(...),
    mapping: str = Form(default=""),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    content = await _read_import_file(file)
    result, _ = _inspect_upload(
        file.filename or "",
        content,
        mapping,
        db,
        current_user.id,
    )
    return result


@router.post("/bulk-import", response_model=LeadImportResult)
async def import_lead_dataset(
    file: UploadFile = File(...),
    mapping: str = Form(default=""),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    content = await _read_import_file(file)
    result, valid_records = _inspect_upload(
        file.filename or "",
        content,
        mapping,
        db,
        current_user.id,
    )
    issues = result["issues"]
    duplicate_count = result["duplicate_count"]
    successful_count = 0
    companies_by_name = {}
    existing_company_names = {
        name
        for (name,) in db.query(func.lower(Company.company_name))
        .filter(
            Company.user_id == current_user.id,
            func.lower(Company.company_name).in_(
                {lead.company_name.lower() for _, lead in valid_records}
            ),
        )
        .all()
    }
    for row, lead_data in valid_records:
        normalized_name = lead_data.company_name.casefold()
        company_values = company_data_from_values(row.values)
        validated_company = CompanyCreate.model_validate(
            {"company_name": lead_data.company_name, **company_values}
        )
        profile_fields = {
            **validated_company.model_dump(exclude={"company_name"}),
            "website": (
                str(validated_company.website)
                if validated_company.website
                else None
            ),
        }
        company = companies_by_name.get(normalized_name)
        if company is None:
            company = get_or_create_company(
                db,
                lead_data.company_name,
                profile_fields,
                user_id=current_user.id,
            )
            companies_by_name[normalized_name] = company
        else:
            for key, value in profile_fields.items():
                if value and not getattr(company, key):
                    setattr(company, key, value)

    def insert_batch(records: list[tuple[SourceRow, LeadCreate]]) -> None:
        nonlocal successful_count, duplicate_count
        if not records:
            return
        try:
            with db.begin_nested():
                db.execute(
                    insert(Lead),
                    [
                        {
                            **lead_data.model_dump(),
                            "user_id": current_user.id,
                            "company_id": companies_by_name[
                                lead_data.company_name.casefold()
                            ].id,
                        }
                        for _, lead_data in records
                    ],
                )
        except IntegrityError:
            if len(records) > 1:
                midpoint = len(records) // 2
                insert_batch(records[:midpoint])
                insert_batch(records[midpoint:])
                return

            row, lead_data = records[0]
            email = str(lead_data.email).casefold()
            existing = (
                db.query(Lead.id)
                .filter(
                    Lead.user_id == current_user.id,
                    func.lower(Lead.email) == email,
                )
                .first()
            )
            if existing is None:
                raise
            duplicate_count += 1
            issues.append(
                {
                    "row_number": row.row_number,
                    "email": email,
                    "kind": "duplicate",
                    "reasons": [
                        "A lead with this email was added during the import."
                    ],
                }
            )
        else:
            successful_count += len(records)

    for offset in range(0, len(valid_records), 250):
        insert_batch(valid_records[offset : offset + 250])
    if successful_count:
        add_notification(
            db,
            user_id=current_user.id,
            event_type="DATASET_IMPORTED",
            title="Lead dataset imported",
            message=f"{successful_count} lead records were added from {result['filename']}.",
            related_type="dataset",
        )
    companies_created = sum(
        name not in existing_company_names for name in companies_by_name
    )
    db.commit()

    return {
        "filename": result["filename"],
        "total_rows": result["total_rows"],
        "successful_count": successful_count,
        "failed_count": result["failed_count"],
        "duplicate_count": duplicate_count,
        "company_count": result["company_count"],
        "companies_created": companies_created,
        "ignored_blank_rows": result["ignored_blank_rows"],
        "issues": issues,
    }


# CREATE LEAD
@router.post("/", response_model=LeadResponse, status_code=201)
def create_lead(
    lead_data: LeadCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    normalized_email = str(lead_data.email).strip().casefold()
    existing_lead = (
        db.query(Lead.id)
        .filter(
            Lead.user_id == current_user.id,
            func.lower(Lead.email) == normalized_email,
        )
        .first()
    )
    if existing_lead is not None:
        raise HTTPException(
            status_code=409,
            detail="A lead with this email already exists",
        )

    company = get_or_create_company(
        db,
        lead_data.company_name,
        user_id=current_user.id,
    )
    lead_payload = lead_data.model_dump()
    lead_payload["email"] = normalized_email
    lead_payload["status"] = _normalize_lead_status(lead_payload["status"])
    lead = Lead(**lead_payload, user_id=current_user.id, company_id=company.id)

    db.add(lead)

    try:
        db.flush()
        add_notification(
            db,
            user_id=current_user.id,
            event_type="LEAD_ADDED",
            title="Lead added",
            message=f"{lead_data.first_name} {lead_data.last_name} was added.",
            related_type="lead",
            related_id=lead.id,
        )
        db.commit()
        db.refresh(lead)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="A lead with this email already exists"
        )

    sync_result = sync_created_lead_to_hubspot(db, lead)
    response = LeadResponse.model_validate(lead)
    response.hubspot_synced = sync_result["hubspot_synced"]
    response.hubspot_sync_status = sync_result["hubspot_sync_status"]
    response.hubspot_sync_error = sync_result["hubspot_sync_error"]
    response.hubspot_sync_warning = sync_result.get("hubspot_sync_warning")
    return response


# GET ALL LEADS
@router.get("/", response_model=list[LeadResponse])
def get_all_leads(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return (
        db.query(Lead)
        .filter(Lead.user_id == current_user.id)
        .order_by(Lead.created_at.desc())
        .all()
    )


# GET SINGLE LEAD
@router.get("/{lead_id}", response_model=LeadResponse)
def get_lead(
    lead_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    lead = (
        db.query(Lead)
        .filter(Lead.id == lead_id, Lead.user_id == current_user.id)
        .first()
    )

    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    return lead


# UPDATE LEAD
@router.patch("/{lead_id}", response_model=LeadResponse)
def update_lead(
    lead_id: str,
    lead_data: LeadUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    lead = (
        db.query(Lead)
        .filter(Lead.id == lead_id, Lead.user_id == current_user.id)
        .first()
    )

    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    update_data = lead_data.model_dump(exclude_unset=True)
    previous_status = (lead.status or "").strip().upper()
    if "email" in update_data and update_data["email"] is not None:
        normalized_email = str(update_data["email"]).strip().casefold()
        email_conflict = (
            db.query(Lead.id)
            .filter(
                Lead.user_id == current_user.id,
                func.lower(Lead.email) == normalized_email,
                Lead.id != lead.id,
            )
            .first()
        )
        if email_conflict is not None:
            raise HTTPException(
                status_code=409,
                detail="A lead with this email already exists",
            )
        update_data["email"] = normalized_email
    if "status" in update_data and update_data["status"] is not None:
        update_data["status"] = _normalize_lead_status(update_data["status"])

    for key, value in update_data.items():
        setattr(lead, key, value)

    if "status" in update_data and update_data["status"] is not None:
        new_status = update_data["status"]
        now = datetime.utcnow()
        if (
            previous_status == "NEW"
            and new_status in ENGAGED_RESPONSE_STATUSES
            and lead.first_response_at is None
        ):
            lead.first_response_at = now
        if new_status == "CONVERTED" and previous_status != "CONVERTED":
            if lead.converted_at is None:
                lead.converted_at = now
        elif new_status != "CONVERTED" and previous_status == "CONVERTED":
            lead.converted_at = None
    if "company_name" in update_data:
        company = get_or_create_company(
            db,
            lead.company_name,
            user_id=current_user.id,
        )
        lead.company_id = company.id
    add_notification(
        db,
        user_id=current_user.id,
        event_type="LEAD_UPDATED",
        title="Lead updated",
        message=f"{lead.first_name} {lead.last_name}'s lead record was updated.",
        related_type="lead",
        related_id=lead.id,
    )

    try:
        db.commit()
        db.refresh(lead)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="A lead with this email already exists"
        )

    return lead


# DELETE LEAD
@router.delete("/{lead_id}")
def delete_lead(
    lead_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    lead = (
        db.query(Lead)
        .filter(Lead.id == lead_id, Lead.user_id == current_user.id)
        .first()
    )

    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    add_notification(
        db,
        user_id=current_user.id,
        event_type="LEAD_DELETED",
        title="Lead deleted",
        message=f"{lead.first_name} {lead.last_name}'s lead record was deleted.",
        related_type="lead",
        related_id=lead.id,
    )
    db.delete(lead)
    db.commit()

    return {"message": "Lead deleted successfully"}
