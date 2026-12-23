from app.models.lead import Lead
from app.schemas.ai import (
    LeadScoreContent,
    LeadScoreFactor,
    LeadScoringRequest,
)

SCORE_METHOD = (
    "Transparent baseline heuristic: role fit 30 points, company context 25 "
    "(company name 8, industry 4, website 2, description 3, employee count 2, "
    "technologies 2, company status 1, and recorded business needs 3), "
    "contactability 15 (email 10, phone 5), CRM pipeline status 15, and "
    "qualification context 15 (lead notes 5, company needs 5, and explicitly "
    "supplied context 5). This score is not a conversion probability or "
    "validated model."
)

DECISION_MAKER_TERMS = (
    "chief",
    "ceo",
    "cto",
    "cfo",
    "coo",
    "founder",
    "owner",
    "president",
    "vice president",
    " vp",
    "director",
    "head of",
)
MANAGER_TERMS = ("manager", "team lead", "supervisor")


def _role_points(job_title: str | None) -> tuple[int, str]:
    title = (job_title or "").strip().lower()
    if not title:
        return 0, "No job title is recorded, so role fit cannot be assessed."
    normalized_title = f" {title} "
    if title == "vp" or title.startswith("vp ") or any(
        term in normalized_title for term in DECISION_MAKER_TERMS
    ):
        return 30, "The recorded title indicates a senior or decision-making role."
    if any(term in title for term in MANAGER_TERMS):
        return 20, "The recorded title indicates a management role."
    return 10, "A job title is present, but decision authority is not established."


def calculate_lead_score(
    lead: Lead,
    context: LeadScoringRequest,
) -> LeadScoreContent:
    role_points, role_explanation = _role_points(lead.job_title)

    company_points = 8
    company_details = ["Company name is present (+8)."]
    if context.industry:
        company_points += 4
        company_details.append("Industry was supplied (+4).")
    if context.company_website:
        company_points += 2
        company_details.append("Company website was supplied (+2).")
    if context.company_description:
        company_points += 3
        company_details.append("Company description was supplied (+3).")
    if context.company_employee_count is not None:
        company_points += 2
        company_details.append("Employee count was supplied (+2).")
    if context.company_technologies:
        company_points += 2
        company_details.append("Technologies were supplied (+2).")
    if context.company_status:
        company_points += 1
        company_details.append("Company status was supplied (+1).")
    if context.company_business_needs:
        company_points += 3
        company_details.append("Recorded business needs were supplied (+3).")

    contact_points = (10 if lead.email else 0) + (5 if lead.phone else 0)
    contact_explanation = (
        f"Email availability contributes {10 if lead.email else 0} of 10 points; "
        f"phone availability contributes {5 if lead.phone else 0} of 5 points."
    )

    status_points = {
        "NEW": 5,
        "CONTACTED": 8,
        "QUALIFIED": 12,
        "PROPOSAL": 13,
        "NEGOTIATION": 14,
        "CONVERTED": 15,
    }.get(lead.status.upper(), 0)
    status_explanation = (
        f"CRM status '{lead.status}' contributes {status_points} of 15 points; "
        "status is not treated as proof of recent engagement."
    )

    context_points = (
        (5 if lead.notes and lead.notes.strip() else 0)
        + (5 if context.company_business_needs else 0)
        + (5 if context.engagement_context else 0)
    )
    context_explanation = (
        f"Stored notes contribute {5 if lead.notes and lead.notes.strip() else 0} "
        f"of 5 points; recorded company needs contribute "
        f"{5 if context.company_business_needs else 0} of 5 points; explicitly "
        f"supplied context contributes "
        f"{5 if context.engagement_context else 0} of 5 points. "
        "No supplied context is assumed to represent verified engagement."
    )

    factors = [
        LeadScoreFactor(
            name="Role fit",
            score=role_points,
            max_score=30,
            explanation=role_explanation,
        ),
        LeadScoreFactor(
            name="Company context",
            score=company_points,
            max_score=25,
            explanation=" ".join(company_details),
        ),
        LeadScoreFactor(
            name="Contactability",
            score=contact_points,
            max_score=15,
            explanation=contact_explanation,
        ),
        LeadScoreFactor(
            name="CRM pipeline status",
            score=status_points,
            max_score=15,
            explanation=status_explanation,
        ),
        LeadScoreFactor(
            name="Supplied qualification context",
            score=context_points,
            max_score=15,
            explanation=context_explanation,
        ),
    ]

    score = sum(factor.score for factor in factors)
    category = (
        "Hot"
        if score >= 70
        else "Warm"
        if score >= 40
        else "Cold"
    )
    strengths = [
        f"{factor.name}: {factor.explanation}"
        for factor in factors
        if factor.score >= factor.max_score * 0.7
    ]
    missing_information = []
    if not lead.job_title:
        missing_information.append("Job title is not recorded.")
    if not context.industry:
        missing_information.append("Industry was not supplied.")
    if not context.company_website and not context.company_description:
        missing_information.append(
            "No company website or description was supplied."
        )
    if context.company_employee_count is None:
        missing_information.append("Company employee count was not supplied.")
    if not context.company_status:
        missing_information.append("Company status was not supplied.")
    if not context.company_technologies:
        missing_information.append("Company technologies were not supplied.")
    if not context.company_business_needs:
        missing_information.append("Company business needs are not recorded.")
    if not lead.notes or not lead.notes.strip():
        missing_information.append("No lead notes are recorded.")
    if not context.engagement_context:
        missing_information.append(
            "No engagement context was supplied; engagement history is not inferred."
        )

    if not lead.job_title:
        next_action = "Confirm the prospect's role and decision responsibilities."
    elif lead.status.upper() == "NEW":
        next_action = (
            "Verify the prospect's business context and personalize initial outreach."
        )
    elif lead.status.upper() == "CONTACTED":
        next_action = (
            "Record any verified response and choose a next step from that context."
        )
    elif lead.status.upper() == "QUALIFIED":
        next_action = (
            "Confirm business needs, decision process, and timing in a discovery step."
        )
    elif lead.status.upper() == "PROPOSAL":
        next_action = (
            "Follow up on the submitted proposal and confirm stakeholder feedback."
        )
    elif lead.status.upper() == "NEGOTIATION":
        next_action = (
            "Finalize commercial terms, procurement requirements, and closing timeline."
        )
    elif lead.status.upper() == "CONVERTED":
        next_action = "Confirm the customer's agreed onboarding or account next step."
    else:
        next_action = "Gather verified role, company, and needs information."

    return LeadScoreContent(
        score=score,
        category=category,
        explanation=(
            f"{category} baseline based on the weighted factors below. "
            "A high score indicates more recorded qualification information, "
            "not a predicted likelihood of conversion."
        ),
        factors=factors,
        strengths=strengths,
        missing_information=missing_information,
        recommended_next_action=next_action,
        score_note=SCORE_METHOD,
    )
