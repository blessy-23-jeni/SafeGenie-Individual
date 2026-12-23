from datetime import date, datetime, time, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload

from app.core.security import get_current_user
from app.database.connection import get_db
from app.models.company import Company
from app.models.follow_up import FollowUp
from app.models.lead import Lead
from app.models.user import User
from app.schemas.follow_up import (
    FollowUpCreate,
    FollowUpItemResponse,
    FollowUpListResponse,
    FollowUpStateFilter,
    FollowUpSuggestionResponse,
    FollowUpUpdate,
)
from app.services.follow_ups import (
    compute_follow_up_summary,
    ensure_utc,
    serialize_follow_up,
    suggest_follow_up_for_lead,
    sync_due_followup_notifications,
)
from app.services.notifications import add_notification

router = APIRouter(
    prefix="/api/follow-ups",
    tags=["Follow-up Scheduler"],
    dependencies=[Depends(get_current_user)],
)


def _get_owned_lead(db: Session, user_id: str, lead_id: str) -> Lead:
    lead = (
        db.query(Lead)
        .options(joinedload(Lead.company))
        .filter(Lead.id == lead_id, Lead.user_id == user_id)
        .first()
    )
    if lead is None:
        raise HTTPException(status_code=404, detail="Lead not found.")
    return lead


def _get_owned_follow_up(db: Session, user_id: str, followup_id: str) -> FollowUp:
    row = (
        db.query(FollowUp)
        .options(joinedload(FollowUp.lead).joinedload(Lead.company))
        .filter(FollowUp.id == followup_id, FollowUp.user_id == user_id)
        .first()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Follow-up not found.")
    return row


@router.get("/", response_model=FollowUpListResponse)
def list_follow_ups(
    state: FollowUpStateFilter = Query(default="all"),
    lead_id: str | None = Query(default=None, max_length=36),
    company_id: str | None = Query(default=None, max_length=36),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    local_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> FollowUpListResponse:
    if start_date and end_date and start_date > end_date:
        raise HTTPException(
            status_code=400,
            detail="Start date cannot be after end date.",
        )

    now_utc = datetime.now(timezone.utc)
    if sync_due_followup_notifications(db, current_user.id, now_utc=now_utc) > 0:
        db.commit()

    query = (
        db.query(FollowUp)
        .join(Lead, FollowUp.lead_id == Lead.id)
        .options(joinedload(FollowUp.lead).joinedload(Lead.company))
        .filter(
            FollowUp.user_id == current_user.id,
            Lead.user_id == current_user.id,
        )
    )

    if lead_id:
        _get_owned_lead(db, current_user.id, lead_id)
        query = query.filter(FollowUp.lead_id == lead_id)
    if company_id:
        company = (
            db.query(Company)
            .filter(Company.id == company_id, Company.user_id == current_user.id)
            .first()
        )
        if company is None:
            raise HTTPException(status_code=404, detail="Company not found.")
        query = query.filter(Lead.company_id == company.id)
    if start_date is not None:
        query = query.filter(
            FollowUp.scheduled_at >= datetime.combine(start_date, time.min, tzinfo=timezone.utc)
        )
    if end_date is not None:
        query = query.filter(
            FollowUp.scheduled_at <= datetime.combine(end_date, time.max, tzinfo=timezone.utc)
        )

    rows = query.order_by(FollowUp.scheduled_at.asc()).all()
    all_serialized = [
        serialize_follow_up(row, now_utc=now_utc, reference_date=local_date)
        for row in rows
    ]
    summary = compute_follow_up_summary(all_serialized)

    if state == "pending":
        filtered = [item for item in all_serialized if item.status == "PENDING"]
    elif state == "due_today":
        filtered = [item for item in all_serialized if item.is_due_today]
    elif state == "upcoming":
        filtered = [
            item
            for item in all_serialized
            if item.status == "PENDING" and not item.is_overdue
        ]
    elif state == "overdue":
        filtered = [item for item in all_serialized if item.is_overdue]
    elif state == "completed":
        filtered = [item for item in all_serialized if item.status == "COMPLETED"]
    elif state == "cancelled":
        filtered = [item for item in all_serialized if item.status == "CANCELLED"]
    else:
        filtered = all_serialized

    return FollowUpListResponse(summary=summary, items=filtered)


@router.post("/", response_model=FollowUpItemResponse, status_code=201)
def create_follow_up(
    payload: FollowUpCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> FollowUpItemResponse:
    lead = _get_owned_lead(db, current_user.id, payload.lead_id)
    now_utc = datetime.now(timezone.utc)
    scheduled_utc = ensure_utc(payload.scheduled_at)

    row = FollowUp(
        user_id=current_user.id,
        lead_id=lead.id,
        title=payload.title,
        channel=payload.channel,
        priority=payload.priority,
        notes=payload.notes,
        scheduled_at=scheduled_utc,
        status="PENDING",
        source=payload.source,
        created_at=now_utc,
        updated_at=now_utc,
    )
    db.add(row)
    db.flush()

    lead_name = f"{lead.first_name} {lead.last_name}".strip()
    add_notification(
        db,
        user_id=current_user.id,
        event_type="FOLLOWUP_SCHEDULED",
        title=f"Follow-up scheduled: {lead_name}",
        message=(
            f"Scheduled \"{row.title}\" ({row.channel}) for {lead_name} "
            f"on {scheduled_utc.strftime('%Y-%m-%d %H:%M UTC')}."
        ),
        related_type="follow_up",
        related_id=row.id,
    )
    db.commit()
    db.refresh(row)
    row = _get_owned_follow_up(db, current_user.id, row.id)
    return serialize_follow_up(row, now_utc=now_utc)


@router.get("/suggestions/{lead_id}", response_model=FollowUpSuggestionResponse)
def get_follow_up_suggestion(
    lead_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> FollowUpSuggestionResponse:
    lead = _get_owned_lead(db, current_user.id, lead_id)
    return suggest_follow_up_for_lead(db, current_user.id, lead)


@router.get("/lead/{lead_id}", response_model=FollowUpListResponse)
def get_lead_follow_up_history(
    lead_id: str,
    local_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> FollowUpListResponse:
    lead = _get_owned_lead(db, current_user.id, lead_id)
    now_utc = datetime.now(timezone.utc)
    if sync_due_followup_notifications(db, current_user.id, now_utc=now_utc) > 0:
        db.commit()

    rows = (
        db.query(FollowUp)
        .options(joinedload(FollowUp.lead).joinedload(Lead.company))
        .filter(
            FollowUp.user_id == current_user.id,
            FollowUp.lead_id == lead.id,
        )
        .order_by(FollowUp.scheduled_at.desc())
        .all()
    )
    items = [
        serialize_follow_up(row, now_utc=now_utc, reference_date=local_date)
        for row in rows
    ]
    return FollowUpListResponse(
        summary=compute_follow_up_summary(items),
        items=items,
    )


@router.patch("/{followup_id}", response_model=FollowUpItemResponse)
def update_follow_up(
    followup_id: str,
    payload: FollowUpUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> FollowUpItemResponse:
    row = _get_owned_follow_up(db, current_user.id, followup_id)
    now_utc = datetime.now(timezone.utc)
    updates = payload.model_dump(exclude_unset=True)

    previous_status = row.status
    previous_scheduled_at = ensure_utc(row.scheduled_at)

    if "title" in updates and updates["title"] is not None:
        row.title = updates["title"]
    if "channel" in updates and updates["channel"] is not None:
        row.channel = updates["channel"]
    if "priority" in updates and updates["priority"] is not None:
        row.priority = updates["priority"]
    if "notes" in updates:
        row.notes = updates["notes"]
    if "completion_notes" in updates:
        row.completion_notes = updates["completion_notes"]
    if "scheduled_at" in updates and updates["scheduled_at"] is not None:
        new_scheduled = ensure_utc(updates["scheduled_at"])
        row.scheduled_at = new_scheduled
        if new_scheduled != previous_scheduled_at and new_scheduled > now_utc:
            row.reminder_notified_at = None
    if "status" in updates and updates["status"] is not None:
        new_status = updates["status"]
        row.status = new_status
        if new_status == "COMPLETED":
            if row.completed_at is None:
                row.completed_at = now_utc
        elif new_status == "PENDING":
            row.completed_at = None
            if ensure_utc(row.scheduled_at) > now_utc:
                row.reminder_notified_at = None
        elif new_status == "CANCELLED":
            row.completed_at = None

    row.updated_at = now_utc
    lead_name = (
        f"{row.lead.first_name} {row.lead.last_name}".strip()
        if row.lead
        else "Lead"
    )
    if row.status == "COMPLETED" and previous_status != "COMPLETED":
        add_notification(
            db,
            user_id=current_user.id,
            event_type="FOLLOWUP_COMPLETED",
            title=f"Follow-up completed: {lead_name}",
            message=f"Completed \"{row.title}\" ({row.channel}) for {lead_name}.",
            related_type="follow_up",
            related_id=row.id,
        )
    elif (
        "scheduled_at" in updates
        and ensure_utc(row.scheduled_at) != previous_scheduled_at
        and row.status == "PENDING"
    ):
        add_notification(
            db,
            user_id=current_user.id,
            event_type="FOLLOWUP_RESCHEDULED",
            title=f"Follow-up rescheduled: {lead_name}",
            message=(
                f"Moved \"{row.title}\" for {lead_name} to "
                f"{ensure_utc(row.scheduled_at).strftime('%Y-%m-%d %H:%M UTC')}."
            ),
            related_type="follow_up",
            related_id=row.id,
        )

    db.commit()
    row = _get_owned_follow_up(db, current_user.id, row.id)
    return serialize_follow_up(row, now_utc=now_utc)


@router.delete("/{followup_id}")
def delete_follow_up(
    followup_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    row = _get_owned_follow_up(db, current_user.id, followup_id)
    db.delete(row)
    db.commit()
    return {"message": "Follow-up deleted successfully."}
