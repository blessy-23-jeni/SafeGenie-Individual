from collections import Counter
from datetime import date, datetime, time, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import ValidationError
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.core.security import get_current_user
from app.database.connection import get_db
from app.models.ai_artifact import AIArtifact
from app.models.company import Company
from app.models.conversation import Conversation
from app.models.lead import Lead
from app.models.user import User
from app.schemas.ai import LeadScoringRequest, OutreachRecommendationContent
from app.schemas.dashboard import DashboardResponse
from app.services.lead_scoring import calculate_lead_score

router = APIRouter(
    prefix="/api/dashboard",
    tags=["Dashboard"],
    dependencies=[Depends(get_current_user)],
)


def _live_score(lead: Lead) -> int:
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
    return calculate_lead_score(lead, context).score


def _priority_from_score(score: int) -> str:
    if score >= 70:
        return "High"
    if score >= 40:
        return "Medium"
    return "Low"


@router.get("/", response_model=DashboardResponse)
def dashboard_data(
    company_id: str | None = Query(default=None, max_length=36),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if start_date and end_date and start_date > end_date:
        raise HTTPException(
            status_code=400,
            detail="Start date cannot be after end date.",
        )

    selected_company = None
    if company_id:
        selected_company = (
            db.query(Company)
            .filter(Company.id == company_id, Company.user_id == current_user.id)
            .first()
        )
        if selected_company is None:
            raise HTTPException(status_code=404, detail="Company not found.")

    companies_query = db.query(Company).filter(Company.user_id == current_user.id)
    leads_query = (
        db.query(Lead)
        .options(joinedload(Lead.company))
        .filter(Lead.user_id == current_user.id)
    )
    if selected_company:
        companies_query = companies_query.filter(Company.id == selected_company.id)
        leads_query = leads_query.filter(Lead.company_id == selected_company.id)

    if start_date is not None:
        leads_query = leads_query.filter(
            Lead.created_at >= datetime.combine(start_date, time.min)
        )
    if end_date is not None:
        leads_query = leads_query.filter(
            Lead.created_at <= datetime.combine(end_date, time.max)
        )

    companies = companies_query.order_by(func.lower(Company.company_name)).all()
    leads = leads_query.order_by(Lead.created_at.asc()).all()
    lead_scores = {lead.id: _live_score(lead) for lead in leads}
    statuses = Counter(lead.status.upper() for lead in leads)
    score_bands = Counter(
        "Hot (70-100)" if score >= 70 else "Warm (40-69)" if score >= 40 else "Cold (0-39)"
        for score in lead_scores.values()
    )

    leads_by_company_counter = Counter(
        (lead.company_id, lead.company.company_name if lead.company else lead.company_name)
        for lead in leads
    )
    leads_by_company = [
        {
            "company_id": key[0],
            "company_name": key[1],
            "count": count,
        }
        for key, count in sorted(
            leads_by_company_counter.items(), key=lambda item: (-item[1], item[0][1].casefold())
        )
    ]

    trend_counts: Counter[str] = Counter()
    earliest = start_date if start_date is not None else (date.today() - timedelta(days=29))
    for lead in leads:
        created = lead.created_at
        if created is None:
            continue
        day = created.date() if isinstance(created, datetime) else created
        if start_date is not None or day >= earliest:
            trend_counts[day.isoformat()] += 1
    creation_trends = [
        {"date": day, "count": trend_counts[day]}
        for day in sorted(trend_counts)
    ]

    leads_grouped_by_company: dict[str, list[Lead]] = {}
    for lead in leads:
        key = lead.company_id or f"name:{lead.company_name.casefold()}"
        leads_grouped_by_company.setdefault(key, []).append(lead)
    company_performance = []
    for key, company_leads in leads_grouped_by_company.items():
        company = company_leads[0].company
        company_performance.append(
            {
                "company_id": company.id if company else None,
                "company_name": company.company_name if company else company_leads[0].company_name,
                "total_leads": len(company_leads),
                "qualified_leads": sum(
                    lead.status.upper() == "QUALIFIED" for lead in company_leads
                ),
                "converted_leads": sum(
                    lead.status.upper() == "CONVERTED" for lead in company_leads
                ),
                "average_score": round(
                    sum(lead_scores[lead.id] for lead in company_leads)
                    / len(company_leads),
                    1,
                ),
            }
        )
    represented_company_ids = {
        item["company_id"] for item in company_performance if item["company_id"]
    }
    for company in companies:
        if company.id not in represented_company_ids:
            company_performance.append(
                {
                    "company_id": company.id,
                    "company_name": company.company_name,
                    "total_leads": 0,
                    "qualified_leads": 0,
                    "converted_leads": 0,
                    "average_score": None,
                }
            )
    company_performance.sort(
        key=lambda item: (-item["total_leads"], item["company_name"].casefold())
    )

    email_query = db.query(func.count(AIArtifact.id)).filter(
        AIArtifact.user_id == current_user.id,
        AIArtifact.artifact_type == "EMAIL_DRAFT",
    )
    if selected_company:
        email_query = email_query.join(Lead, AIArtifact.lead_id == Lead.id).filter(
            Lead.company_id == selected_company.id,
            Lead.user_id == current_user.id,
        )
    if start_date is not None:
        email_query = email_query.filter(
            AIArtifact.created_at >= datetime.combine(start_date, time.min, tzinfo=timezone.utc)
        )
    if end_date is not None:
        email_query = email_query.filter(
            AIArtifact.created_at <= datetime.combine(end_date, time.max, tzinfo=timezone.utc)
        )
    emails_generated = email_query.scalar() or 0

    total_leads_count = len(leads)
    qualified_leads_count = statuses.get("QUALIFIED", 0)
    converted_leads_count = statuses.get("CONVERTED", 0) + statuses.get("CLOSED_WON", 0)
    conversion_rate = (
        round((converted_leads_count / total_leads_count) * 100, 1)
        if total_leads_count > 0
        else None
    )

    def _to_naive_utc(value: datetime) -> datetime:
        if value.tzinfo is not None:
            return value.astimezone(timezone.utc).replace(tzinfo=None)
        return value

    sales_pipeline = [
        {
            "stage": "New Leads",
            "count": statuses.get("NEW", 0),
            "supported": True,
            "source_status": "NEW",
        },
        {
            "stage": "Qualified",
            "count": qualified_leads_count,
            "supported": True,
            "source_status": "QUALIFIED",
        },
        {
            "stage": "Proposal",
            "count": statuses.get("PROPOSAL", 0),
            "supported": True,
            "source_status": "PROPOSAL",
        },
        {
            "stage": "Negotiation",
            "count": statuses.get("NEGOTIATION", 0),
            "supported": True,
            "source_status": "NEGOTIATION",
        },
        {
            "stage": "Closed Won",
            "count": converted_leads_count,
            "supported": True,
            "source_status": "CONVERTED",
        },
    ]
    contacted_unmapped = statuses.get("CONTACTED", 0)
    pipeline_note = (
        f"{contacted_unmapped} lead(s) are currently in Contacted status (prior to Qualified/Proposal)."
        if contacted_unmapped > 0
        else None
    )

    rec_query = (
        db.query(AIArtifact, Lead)
        .join(Lead, AIArtifact.lead_id == Lead.id)
        .options(joinedload(Lead.company))
        .filter(
            AIArtifact.user_id == current_user.id,
            Lead.user_id == current_user.id,
            AIArtifact.artifact_type == "OUTREACH_RECOMMENDATION",
        )
    )
    if selected_company:
        rec_query = rec_query.filter(Lead.company_id == selected_company.id)
    if start_date is not None:
        rec_query = rec_query.filter(
            AIArtifact.created_at >= datetime.combine(start_date, time.min, tzinfo=timezone.utc)
        )
    if end_date is not None:
        rec_query = rec_query.filter(
            AIArtifact.created_at <= datetime.combine(end_date, time.max, tzinfo=timezone.utc)
        )

    latest_recs_by_lead: dict[str, tuple[AIArtifact, Lead, OutreachRecommendationContent]] = {}
    for artifact, lead in rec_query.order_by(AIArtifact.created_at.desc()).limit(50).all():
        if lead.id in latest_recs_by_lead:
            continue
        try:
            content = OutreachRecommendationContent.model_validate(artifact.output_data)
        except ValidationError:
            continue
        latest_recs_by_lead[lead.id] = (artifact, lead, content)

    priority_rank = {"High": 0, "Medium": 1, "Low": 2}
    followup_recommendations = []
    for artifact, lead, content in latest_recs_by_lead.values():
        score = lead_scores.get(lead.id)
        if score is None:
            score = _live_score(lead)
        priority = _priority_from_score(score)
        followup_recommendations.append(
            {
                "artifact_id": artifact.id,
                "lead_id": lead.id,
                "lead_name": f"{lead.first_name} {lead.last_name}".strip(),
                "lead_email": lead.email,
                "company_name": lead.company.company_name if lead.company else lead.company_name,
                "lead_status": lead.status,
                "priority": priority,
                "lead_score": score,
                "recommended_channel": content.recommended_channel,
                "recommended_next_action": content.recommended_next_action,
                "suggested_approach": content.suggested_approach,
                "generated_at": artifact.created_at,
            }
        )
    followup_recommendations.sort(
        key=lambda item: (
            priority_rank.get(item["priority"], 3),
            -item["lead_score"],
            -item["generated_at"].timestamp(),
        )
    )
    followup_recommendations = followup_recommendations[:6]

    open_pipeline_statuses = {
        "NEW",
        "CONTACTED",
        "QUALIFIED",
        "PROPOSAL",
        "NEGOTIATION",
    }
    open_deal_values = [
        float(lead.deal_value)
        for lead in leads
        if (lead.status or "").strip().upper() in open_pipeline_statuses
        and lead.deal_value is not None
    ]
    if open_deal_values:
        pipeline_value: float | None = round(sum(open_deal_values), 2)
        pipeline_value_note = (
            f"Calculated from {len(open_deal_values)} open pipeline lead(s) "
            "with recorded deal values."
        )
    else:
        pipeline_value = None
        pipeline_value_note = (
            "Unavailable: no open pipeline leads in this range have recorded deal values."
        )

    lead_ids = [lead.id for lead in leads]
    engagement_times_by_lead: dict[str, list[tuple[str, datetime | None, datetime | None]]] = {}
    if lead_ids:
        for lead_id, source_type, meeting_date, conv_created_at in (
            db.query(
                Conversation.lead_id,
                Conversation.source_type,
                Conversation.meeting_date,
                Conversation.created_at,
            )
            .filter(
                Conversation.user_id == current_user.id,
                Conversation.lead_id.in_(lead_ids),
            )
            .all()
        ):
            if lead_id is not None:
                engagement_times_by_lead.setdefault(lead_id, []).append(
                    (source_type, meeting_date, conv_created_at)
                )

    response_hours: list[float] = []
    for lead in leads:
        if lead.created_at is None:
            continue
        created_dt = _to_naive_utc(lead.created_at)
        response_candidates: list[datetime] = []
        if lead.first_response_at is not None:
            tracked_dt = _to_naive_utc(lead.first_response_at)
            if tracked_dt >= created_dt:
                response_candidates.append(tracked_dt)
        for source_type, meeting_date, conv_created_at in engagement_times_by_lead.get(
            lead.id, []
        ):
            if source_type == "manual":
                raw_ts = meeting_date if meeting_date is not None else conv_created_at
            else:
                # For synced HubSpot engagements, only use the actual event time,
                # never the local sync import timestamp.
                raw_ts = meeting_date
            if raw_ts is None:
                continue
            candidate_dt = _to_naive_utc(raw_ts)
            if candidate_dt >= created_dt:
                response_candidates.append(candidate_dt)
        if response_candidates:
            first_dt = min(response_candidates)
            response_hours.append((first_dt - created_dt).total_seconds() / 3600.0)
    if response_hours:
        average_response_time_hours: float | None = round(
            sum(response_hours) / len(response_hours), 1
        )
        average_response_time_note = (
            f"Averaged across {len(response_hours)} lead(s) from tracked "
            "responses and engagement logs."
        )
    else:
        average_response_time_hours = None
        average_response_time_note = (
            "Unavailable: no leads in this range have recorded first-response timestamps."
        )

    sales_cycle_days: list[float] = []
    for lead in leads:
        if (lead.status or "").strip().upper() not in {"CONVERTED", "CLOSED_WON"}:
            continue
        if lead.converted_at is None or lead.created_at is None:
            continue
        created_dt = _to_naive_utc(lead.created_at)
        converted_dt = _to_naive_utc(lead.converted_at)
        if converted_dt >= created_dt:
            sales_cycle_days.append((converted_dt - created_dt).total_seconds() / 86400.0)
    if sales_cycle_days:
        average_sales_cycle_days: float | None = round(
            sum(sales_cycle_days) / len(sales_cycle_days), 1
        )
        average_sales_cycle_note = (
            f"Averaged across {len(sales_cycle_days)} converted lead(s) with tracked "
            "conversion dates."
        )
    else:
        average_sales_cycle_days = None
        average_sales_cycle_note = (
            "Unavailable: no converted leads in this range have tracked "
            "conversion close dates."
        )

    return {
        "start_date": start_date.isoformat() if start_date else None,
        "end_date": end_date.isoformat() if end_date else None,
        "total_companies": len(companies),
        "total_leads": total_leads_count,
        "qualified_leads": qualified_leads_count,
        "converted_leads": converted_leads_count,
        "conversion_rate": conversion_rate,
        "pipeline_value": pipeline_value,
        "pipeline_value_note": pipeline_value_note,
        "average_response_time_hours": average_response_time_hours,
        "average_response_time_note": average_response_time_note,
        "average_sales_cycle_days": average_sales_cycle_days,
        "average_sales_cycle_note": average_sales_cycle_note,
        "average_lead_score": (
            round(sum(lead_scores.values()) / len(lead_scores), 1)
            if lead_scores
            else None
        ),
        "emails_generated": emails_generated,
        "status_distribution": [
            {"status": status, "count": count}
            for status, count in sorted(statuses.items())
        ],
        "score_distribution": [
            {"band": band, "count": score_bands.get(band, 0)}
            for band in ("Cold (0-39)", "Warm (40-69)", "Hot (70-100)")
        ],
        "leads_by_company": leads_by_company,
        "lead_creation_trends": creation_trends,
        "company_performance": company_performance,
        "sales_pipeline": sales_pipeline,
        "pipeline_unmapped_contacted": contacted_unmapped,
        "pipeline_note": pipeline_note,
        "followup_recommendations": followup_recommendations,
    }
