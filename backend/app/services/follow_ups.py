from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy.orm import Session, joinedload

from app.models.conversation import Conversation
from app.models.follow_up import FollowUp
from app.models.lead import Lead
from app.schemas.ai import LeadScoringRequest
from app.schemas.follow_up import (
    FollowUpChannel,
    FollowUpItemResponse,
    FollowUpPriority,
    FollowUpSuggestionResponse,
    FollowUpSummaryCounts,
)
from app.services.lead_scoring import calculate_lead_score
from app.services.notifications import add_notification

REMINDER_LOOKAHEAD_MINUTES = 15


def ensure_utc(value: datetime) -> datetime:
    """Normalize a naive or timezone-aware datetime to UTC."""
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _advance_to_weekday(day: date) -> date:
    """Shift Saturday/Sunday dates forward to Monday for business follow-ups."""
    while day.weekday() >= 5:
        day += timedelta(days=1)
    return day


def serialize_follow_up(
    item: FollowUp,
    *,
    now_utc: datetime | None = None,
    reference_date: date | None = None,
) -> FollowUpItemResponse:
    """Convert a FollowUp ORM row into an API response with derived due/overdue flags."""
    current_utc = ensure_utc(now_utc or datetime.now(timezone.utc))
    today = reference_date or current_utc.date()
    scheduled_utc = ensure_utc(item.scheduled_at)
    lead = item.lead
    company = lead.company if lead else None
    is_pending = item.status == "PENDING"
    is_overdue = is_pending and scheduled_utc < current_utc
    is_due_today = is_pending and scheduled_utc.date() == today

    return FollowUpItemResponse(
        id=item.id,
        lead_id=item.lead_id,
        lead_name=(
            f"{lead.first_name} {lead.last_name}".strip() if lead else "Unknown Lead"
        ),
        lead_email=lead.email if lead else "",
        lead_status=(lead.status or "NEW").upper() if lead else "UNKNOWN",
        company_id=lead.company_id if lead else None,
        company_name=(
            company.company_name
            if company
            else (lead.company_name if lead else "Unknown Company")
        ),
        title=item.title,
        channel=item.channel,
        priority=item.priority,
        notes=item.notes,
        scheduled_at=scheduled_utc,
        status=item.status,
        is_overdue=is_overdue,
        is_due_today=is_due_today,
        completed_at=ensure_utc(item.completed_at) if item.completed_at else None,
        completion_notes=item.completion_notes,
        reminder_notified_at=(
            ensure_utc(item.reminder_notified_at)
            if item.reminder_notified_at
            else None
        ),
        source=item.source,
        created_at=ensure_utc(item.created_at),
        updated_at=ensure_utc(item.updated_at),
    )


def compute_follow_up_summary(
    items: list[FollowUpItemResponse],
) -> FollowUpSummaryCounts:
    """Compute counts across pending, due-today, overdue, completed, and cancelled states."""
    pending_count = sum(1 for item in items if item.status == "PENDING")
    due_today_count = sum(1 for item in items if item.is_due_today)
    overdue_count = sum(1 for item in items if item.is_overdue)
    completed_count = sum(1 for item in items if item.status == "COMPLETED")
    cancelled_count = sum(1 for item in items if item.status == "CANCELLED")
    return FollowUpSummaryCounts(
        total_count=len(items),
        pending_count=pending_count,
        due_today_count=due_today_count,
        overdue_count=overdue_count,
        completed_count=completed_count,
        cancelled_count=cancelled_count,
    )


def sync_due_followup_notifications(
    db: Session,
    user_id: str,
    *,
    now_utc: datetime | None = None,
    commit: bool = False,
) -> int:
    """Create at most one due/overdue reminder notification per pending follow-up."""
    current_utc = ensure_utc(now_utc or datetime.now(timezone.utc))
    cutoff = current_utc + timedelta(minutes=REMINDER_LOOKAHEAD_MINUTES)

    due_rows = (
        db.query(FollowUp)
        .options(joinedload(FollowUp.lead))
        .filter(
            FollowUp.user_id == user_id,
            FollowUp.status == "PENDING",
            FollowUp.reminder_notified_at.is_(None),
            FollowUp.scheduled_at <= cutoff,
        )
        .order_by(FollowUp.scheduled_at.asc())
        .limit(25)
        .all()
    )
    if not due_rows:
        return 0

    created = 0
    for row in due_rows:
        scheduled_utc = ensure_utc(row.scheduled_at)
        lead_name = (
            f"{row.lead.first_name} {row.lead.last_name}".strip()
            if row.lead
            else "Lead"
        )
        is_overdue = scheduled_utc < current_utc
        event_type = "FOLLOWUP_OVERDUE" if is_overdue else "FOLLOWUP_DUE"
        title = (
            f"Overdue follow-up: {lead_name}"
            if is_overdue
            else f"Follow-up due soon: {lead_name}"
        )
        message = (
            f"\"{row.title}\" ({row.channel}) for {lead_name} "
            f"was scheduled for {scheduled_utc.strftime('%Y-%m-%d %H:%M UTC')}."
            if is_overdue
            else f"\"{row.title}\" ({row.channel}) for {lead_name} "
            f"is due at {scheduled_utc.strftime('%Y-%m-%d %H:%M UTC')}."
        )
        add_notification(
            db,
            user_id=user_id,
            event_type=event_type,
            title=title,
            message=message,
            related_type="follow_up",
            related_id=row.id,
        )
        row.reminder_notified_at = current_utc
        created += 1

    if commit:
        db.commit()
    else:
        db.flush()
    return created


def suggest_follow_up_for_lead(
    db: Session,
    user_id: str,
    lead: Lead,
    *,
    now_utc: datetime | None = None,
) -> FollowUpSuggestionResponse:
    """Compute a deterministic best follow-up slot and rationale from lead status & activity."""
    current_utc = ensure_utc(now_utc or datetime.now(timezone.utc))
    company = lead.company
    context = LeadScoringRequest(
        industry=company.industry if company else None,
        company_website=company.website if company and company.website else None,
        company_description=company.description if company else None,
        company_employee_count=company.employee_count if company else None,
        company_technologies=company.technologies if company else None,
        company_status=company.status if company else None,
        company_business_needs=company.business_needs if company else None,
    )
    score_result = calculate_lead_score(lead, context)
    score = score_result.score
    status_upper = (lead.status or "NEW").strip().upper()

    latest_conv = (
        db.query(Conversation)
        .filter(
            Conversation.user_id == user_id,
            Conversation.lead_id == lead.id,
        )
        .order_by(Conversation.created_at.desc())
        .first()
    )
    latest_completed = (
        db.query(FollowUp)
        .filter(
            FollowUp.user_id == user_id,
            FollowUp.lead_id == lead.id,
            FollowUp.status == "COMPLETED",
        )
        .order_by(FollowUp.completed_at.desc())
        .first()
    )
    pending_followups = (
        db.query(FollowUp)
        .filter(
            FollowUp.user_id == user_id,
            FollowUp.lead_id == lead.id,
            FollowUp.status == "PENDING",
        )
        .order_by(FollowUp.scheduled_at.asc())
        .all()
    )

    activity_candidates: list[datetime] = []
    if lead.first_response_at is not None:
        activity_candidates.append(ensure_utc(lead.first_response_at))
    if latest_conv is not None:
        activity_candidates.append(
            ensure_utc(latest_conv.meeting_date or latest_conv.created_at)
        )
    if latest_completed is not None and latest_completed.completed_at is not None:
        activity_candidates.append(ensure_utc(latest_completed.completed_at))
    last_activity = max(activity_candidates) if activity_candidates else None

    days_idle = (
        (current_utc - (last_activity or ensure_utc(lead.created_at))).total_seconds()
        / 86400.0
        if lead.created_at is not None or last_activity is not None
        else 0.0
    )

    lead_name = f"{lead.first_name} {lead.last_name}".strip()
    channel: FollowUpChannel
    priority: FollowUpPriority

    if status_upper == "NEGOTIATION":
        days_ahead = 1
        preferred_hour = 10
        channel = "CALL"
        priority = "HIGH"
        title = f"Negotiation closing call with {lead_name}"
        cadence_note = "Active negotiation deals benefit from next-business-day follow-up."
    elif status_upper == "PROPOSAL":
        days_ahead = 2 if score < 75 else 1
        preferred_hour = 10
        channel = "CALL" if score >= 65 else "EMAIL"
        priority = "HIGH" if score >= 65 else "MEDIUM"
        title = f"Proposal review follow-up with {lead_name}"
        cadence_note = "Proposal-stage leads convert best when reviewed within 1–2 business days."
    elif status_upper == "QUALIFIED":
        days_ahead = 1 if score >= 70 or days_idle >= 4 else 2
        preferred_hour = 14
        channel = "MEETING" if score >= 75 else "CALL"
        priority = "HIGH" if score >= 70 else "MEDIUM"
        title = f"Discovery & next-step sync with {lead_name}"
        cadence_note = f"Qualified lead scored {score}/100 with {days_idle:.1f} day(s) since last touch."
    elif status_upper == "CONTACTED":
        days_ahead = 2 if days_idle >= 3 else 3
        preferred_hour = 10
        channel = "EMAIL" if score < 60 else "CALL"
        priority = "MEDIUM" if score >= 45 else "LOW"
        title = f"Check-in touchpoint with {lead_name}"
        cadence_note = f"Lead was previously contacted and has been idle {days_idle:.1f} day(s)."
    elif status_upper == "CONVERTED":
        days_ahead = 14
        preferred_hour = 11
        channel = "EMAIL"
        priority = "LOW"
        title = f"Post-conversion onboarding check-in for {lead_name}"
        cadence_note = "Converted accounts benefit from a 2-week onboarding check-in."
    else:
        # NEW lead
        days_ahead = 0 if score >= 70 and current_utc.hour < 16 else 1
        preferred_hour = min(max(current_utc.hour + 2, 10), 16) if days_ahead == 0 else 10
        channel = "CALL" if score >= 65 else "EMAIL"
        priority = "HIGH" if score >= 70 else "MEDIUM"
        title = f"Initial outreach to {lead_name}"
        cadence_note = f"New lead (score {score}/100) awaiting initial outreach."

    target_day = _advance_to_weekday((current_utc + timedelta(days=days_ahead)).date())
    suggested_at = datetime.combine(
        target_day,
        time(preferred_hour, 0),
        tzinfo=timezone.utc,
    )
    if suggested_at <= current_utc + timedelta(minutes=30):
        target_day = _advance_to_weekday(current_utc.date() + timedelta(days=1))
        suggested_at = datetime.combine(target_day, time(10, 0), tzinfo=timezone.utc)

    # Avoid colliding on the same day if a pending follow-up is already scheduled then
    existing_days = {ensure_utc(row.scheduled_at).date() for row in pending_followups}
    while suggested_at.date() in existing_days:
        next_day = _advance_to_weekday(suggested_at.date() + timedelta(days=1))
        suggested_at = datetime.combine(next_day, time(preferred_hour, 0), tzinfo=timezone.utc)

    activity_summary = (
        f"Last recorded activity: {last_activity.strftime('%Y-%m-%d')}."
        if last_activity
        else "No prior response or conversation logged yet."
    )
    pending_note = (
        f" Shifted clear of {len(pending_followups)} existing pending follow-up(s)."
        if pending_followups
        else ""
    )

    return FollowUpSuggestionResponse(
        lead_id=lead.id,
        lead_name=lead_name,
        lead_status=status_upper,
        lead_score=score,
        suggested_at=suggested_at,
        suggested_title=title[:160],
        suggested_channel=channel,
        suggested_priority=priority,
        reason=f"{cadence_note} {activity_summary}{pending_note}".strip(),
        last_activity_at=last_activity,
        existing_pending_count=len(pending_followups),
    )
