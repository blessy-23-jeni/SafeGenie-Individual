"""Customer sentiment analytics, quote verification, and trajectory tracking."""

from __future__ import annotations

import re
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Literal

from sqlalchemy.orm import Session

from app.models.company import Company
from app.models.conversation import Conversation
from app.models.lead import Lead
from app.schemas.conversations import (
    ConversationIntelligenceContent,
    CustomerSentimentTrendGroup,
    SentimentAnalyticsResponse,
    SentimentDistributionSummary,
    SentimentTrendDirection,
    SentimentTrendPoint,
)

SENTIMENT_ANALYTICS_NOTICE = (
    "Sentiment confidence values are AI model estimates derived from saved "
    "conversation transcripts and extracted attachments, not factual guarantees."
)

POLARITY_SCORE_MAP: dict[str, float] = {
    "Positive": 1.0,
    "Neutral": 0.0,
    "Cautious": 0.0,
    "Negative": -1.0,
}

TREND_SORT_PRIORITY: dict[SentimentTrendDirection, int] = {
    "declining": 0,
    "improving": 1,
    "stable": 2,
    "insufficient_data": 3,
}


class SentimentLookupError(Exception):
    pass


def sentiment_polarity(sentiment: str | None) -> float:
    return POLARITY_SCORE_MAP.get(sentiment or "Neutral", 0.0)


def _normalize_whitespace(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip().casefold()


def verify_grounding_evidence(
    quotes: list[str] | None,
    source_texts: list[str],
) -> list[str]:
    """Keep only non-empty quotes directly present in the conversation source texts."""
    if not quotes or not source_texts:
        return []

    normalized_corpus = _normalize_whitespace(" ".join(t for t in source_texts if t))
    if not normalized_corpus:
        return []

    verified: list[str] = []
    seen: set[str] = set()
    for raw in quotes:
        candidate = (raw or "").strip().strip("\"'“”‘’")
        if len(candidate) < 4:
            continue
        norm_candidate = _normalize_whitespace(candidate)
        if not norm_candidate or norm_candidate in seen:
            continue
        if norm_candidate in normalized_corpus:
            seen.add(norm_candidate)
            verified.append(candidate[:300])
        if len(verified) >= 5:
            break
    return verified


def _clean_string_list(values: list[str] | None, max_items: int = 6) -> list[str]:
    if not values:
        return []
    cleaned: list[str] = []
    seen: set[str] = set()
    for item in values:
        text = (item or "").strip()
        if not text:
            continue
        key = text.casefold()
        if key in seen:
            continue
        seen.add(key)
        cleaned.append(text)
        if len(cleaned) >= max_items:
            break
    return cleaned


def sanitize_intelligence_payload(
    intelligence: ConversationIntelligenceContent,
    source_texts: list[str],
) -> dict[str, Any]:
    """Normalize structured intelligence fields and verify evidence quotes against sources."""
    payload = intelligence.model_dump(mode="json")
    confidence = payload.get("sentiment_confidence")
    if isinstance(confidence, (int, float)):
        payload["sentiment_confidence"] = round(max(0.0, min(1.0, float(confidence))), 2)
    if payload.get("interest_level") is None:
        payload["interest_level"] = payload.get("engagement_level")
    payload["sentiment_evidence"] = verify_grounding_evidence(
        intelligence.sentiment_evidence,
        source_texts,
    )
    for key in (
        "hesitation_indicators",
        "satisfaction_indicators",
        "concerns_and_expectations",
        "buying_signals",
        "objections_or_risks",
        "pain_points",
    ):
        payload[key] = _clean_string_list(payload.get(key))
    if isinstance(payload.get("sentiment_explanation"), str):
        payload["sentiment_explanation"] = payload["sentiment_explanation"].strip() or None
    if isinstance(payload.get("interest_explanation"), str):
        payload["interest_explanation"] = payload["interest_explanation"].strip() or None
    return payload


def _to_utc_datetime(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _classify_trend(points: list[SentimentTrendPoint]) -> tuple[SentimentTrendDirection, float | None]:
    if len(points) < 2:
        return "insufficient_data", None
    prior = points[:-1]
    baseline = sum(p.polarity_score for p in prior) / len(prior)
    delta = round(points[-1].polarity_score - baseline, 2)
    if delta >= 0.35:
        return "improving", delta
    if delta <= -0.35:
        return "declining", delta
    return "stable", delta


def compute_sentiment_analytics(
    db: Session,
    user_id: str,
    *,
    scope: Literal["lead", "company"] = "lead",
    lead_id: str | None = None,
    company_id: str | None = None,
) -> SentimentAnalyticsResponse:
    if lead_id:
        lead = (
            db.query(Lead)
            .filter(Lead.id == lead_id, Lead.user_id == user_id)
            .first()
        )
        if lead is None:
            raise SentimentLookupError("Lead not found.")

    if company_id:
        company = (
            db.query(Company)
            .filter(Company.id == company_id, Company.user_id == user_id)
            .first()
        )
        if company is None:
            raise SentimentLookupError("Company not found.")

    query = db.query(Conversation).filter(Conversation.user_id == user_id)
    if lead_id:
        query = query.filter(Conversation.lead_id == lead_id)
    if company_id:
        query = query.filter(Conversation.company_id == company_id)

    conversations = query.all()

    leads_by_id: dict[str, Lead] = {
        row.id: row
        for row in db.query(Lead).filter(Lead.user_id == user_id).all()
    }
    companies_by_id: dict[str, Company] = {
        row.id: row
        for row in db.query(Company).filter(Company.user_id == user_id).all()
    }

    positive_count = 0
    neutral_count = 0
    cautious_count = 0
    negative_count = 0
    high_interest_count = 0
    medium_interest_count = 0
    low_interest_count = 0
    confidences: list[float] = []

    grouped_points: dict[str, list[SentimentTrendPoint]] = defaultdict(list)

    ordered_conversations = sorted(
        conversations,
        key=lambda conv: _to_utc_datetime(conv.meeting_date or conv.created_at),
    )

    analyzed_total = 0
    for conv in ordered_conversations:
        intel = conv.intelligence if isinstance(conv.intelligence, dict) else None
        if not intel:
            continue
        sentiment = intel.get("overall_sentiment")
        if sentiment not in POLARITY_SCORE_MAP:
            continue

        analyzed_total += 1
        if sentiment == "Positive":
            positive_count += 1
        elif sentiment == "Neutral":
            neutral_count += 1
        elif sentiment == "Cautious":
            cautious_count += 1
        elif sentiment == "Negative":
            negative_count += 1

        interest = intel.get("interest_level") or intel.get("engagement_level")
        if interest == "High":
            high_interest_count += 1
        elif interest == "Medium":
            medium_interest_count += 1
        elif interest == "Low":
            low_interest_count += 1

        raw_conf = intel.get("sentiment_confidence")
        confidence_val: float | None = None
        if isinstance(raw_conf, (int, float)):
            confidence_val = round(max(0.0, min(1.0, float(raw_conf))), 2)
            confidences.append(confidence_val)

        entity_id = conv.lead_id if scope == "lead" else conv.company_id
        if not entity_id:
            continue
        if scope == "lead" and entity_id not in leads_by_id:
            continue
        if scope == "company" and entity_id not in companies_by_id:
            continue

        grouped_points[entity_id].append(
            SentimentTrendPoint(
                conversation_id=conv.id,
                title=conv.title,
                source_type=conv.source_type,
                timestamp=_to_utc_datetime(conv.meeting_date or conv.created_at),
                sentiment=sentiment,
                polarity_score=sentiment_polarity(sentiment),
                sentiment_confidence=confidence_val,
                interest_level=interest if interest in ("High", "Medium", "Low") else None,
                engagement_level=(
                    intel.get("engagement_level")
                    if intel.get("engagement_level") in ("High", "Medium", "Low")
                    else None
                ),
            )
        )

    trends: list[CustomerSentimentTrendGroup] = []
    improving_groups = 0
    declining_groups = 0
    stable_groups = 0

    for entity_id, pts in grouped_points.items():
        direction, delta = _classify_trend(pts)
        if direction == "improving":
            improving_groups += 1
        elif direction == "declining":
            declining_groups += 1
        elif direction == "stable":
            stable_groups += 1

        if scope == "lead":
            lead_obj = leads_by_id[entity_id]
            entity_name = f"{lead_obj.first_name} {lead_obj.last_name}".strip()
            comp_obj = companies_by_id.get(lead_obj.company_id or "")
            subtitle = comp_obj.company_name if comp_obj else lead_obj.company_name
        else:
            comp_obj = companies_by_id[entity_id]
            entity_name = comp_obj.company_name
            subtitle = comp_obj.industry

        latest = pts[-1]
        trends.append(
            CustomerSentimentTrendGroup(
                entity_type=scope,
                entity_id=entity_id,
                entity_name=entity_name,
                subtitle=subtitle,
                analyzed_count=len(pts),
                latest_sentiment=latest.sentiment,
                latest_interest_level=latest.interest_level,
                latest_confidence=latest.sentiment_confidence,
                trend_direction=direction,
                polarity_delta=delta,
                points=pts,
            )
        )

    trends.sort(
        key=lambda grp: (
            TREND_SORT_PRIORITY[grp.trend_direction],
            -grp.analyzed_count,
            -grp.points[-1].timestamp.timestamp(),
        )
    )

    avg_confidence = (
        round(sum(confidences) / len(confidences), 2) if confidences else None
    )

    return SentimentAnalyticsResponse(
        scope=scope,
        summary=SentimentDistributionSummary(
            total_conversations=len(conversations),
            analyzed_conversations=analyzed_total,
            positive_count=positive_count,
            neutral_count=neutral_count,
            cautious_count=cautious_count,
            negative_count=negative_count,
            high_interest_count=high_interest_count,
            medium_interest_count=medium_interest_count,
            low_interest_count=low_interest_count,
            average_confidence=avg_confidence,
            improving_groups=improving_groups,
            declining_groups=declining_groups,
            stable_groups=stable_groups,
        ),
        trends=trends,
        notice=SENTIMENT_ANALYTICS_NOTICE,
    )
