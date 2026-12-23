import json
import os
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, inspect
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.security import create_access_token, hash_password
from app.database.connection import Base, get_db
from app.database.migrations import migrate_additive_columns
from app.models.company import Company
from app.models.conversation import ActionItem, Conversation
from app.models.lead import Lead
from app.models.user import User
from app.routers.agent import router as agent_router
from app.routers.conversations import router as conversations_router
from app.schemas.agent import AgentChatGeminiOutput
from app.schemas.conversations import (
    ConversationAnalysisOutput,
    ConversationIntelligenceContent,
    ExtractedActionItem,
    MeetingSummaryContent,
)
from app.services.sentiment_analytics import verify_grounding_evidence


def _rich_intelligence(
    *,
    sentiment: str = "Positive",
    confidence: float = 0.87,
    interest: str = "High",
    evidence: list[str] | None = None,
) -> ConversationIntelligenceContent:
    return ConversationIntelligenceContent(
        overall_sentiment=sentiment,  # type: ignore[arg-type]
        sentiment_confidence=confidence,
        sentiment_explanation="Buyer expressed clear interest and next steps.",
        sentiment_evidence=evidence if evidence is not None else [],
        engagement_level=interest,  # type: ignore[arg-type]
        interest_level=interest,  # type: ignore[arg-type]
        interest_explanation="Asked for annual pricing and onboarding slot.",
        key_topics=["Pricing", "Onboarding"],
        buying_signals=["Requested annual agreement draft"],
        hesitation_indicators=["Needs CFO budget sign-off"],
        objections_or_risks=["Timeline tight for Q1"],
        pain_points=["Slow manual CRM updates"],
        satisfaction_indicators=["Praised automated follow-up workflow"],
        concerns_and_expectations=["Expects SSO support before launch"],
        recommended_next_steps=["Send pricing agreement and SSO docs."],
    )


class CustomerSentimentTests(unittest.TestCase):
    def setUp(self) -> None:
        env_patcher = patch.dict(
            os.environ,
            {
                "JWT_SECRET_KEY": "test_secret_key_for_sentiment_suite",
                "HUBSPOT_ACCESS_TOKEN": "",
            },
        )
        env_patcher.start()
        self.addCleanup(env_patcher.stop)

        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )

        @event.listens_for(self.engine, "connect")
        def _fk_on(dbapi_conn, _record):
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

        Base.metadata.create_all(bind=self.engine)
        migrate_additive_columns(self.engine)

        with Session(self.engine) as db:
            self.user_a = User(
                full_name="Sentiment Tester A",
                email="sent_a@example.com",
                password_hash=hash_password("StrongPass#2026!"),
            )
            self.user_b = User(
                full_name="Sentiment Tester B",
                email="sent_b@example.com",
                password_hash=hash_password("StrongPass#2026!"),
            )
            db.add_all([self.user_a, self.user_b])
            db.flush()

            self.comp_a = Company(
                user_id=self.user_a.id,
                company_name="Apex Robotics",
                industry="Automation",
            )
            self.comp_b = Company(
                user_id=self.user_b.id,
                company_name="Beta Retail",
                industry="Retail",
            )
            db.add_all([self.comp_a, self.comp_b])
            db.flush()

            self.lead_a = Lead(
                user_id=self.user_a.id,
                company_id=self.comp_a.id,
                first_name="Jordan",
                last_name="Blake",
                email="jordan@apexrobotics.example.com",
                company_name="Apex Robotics",
                status="PROPOSAL",
            )
            self.lead_a2 = Lead(
                user_id=self.user_a.id,
                company_id=self.comp_a.id,
                first_name="Taylor",
                last_name="Reed",
                email="taylor@apexrobotics.example.com",
                company_name="Apex Robotics",
                status="QUALIFIED",
            )
            db.add_all([self.lead_a, self.lead_a2])
            db.commit()
            db.refresh(self.user_a)
            db.refresh(self.user_b)
            db.refresh(self.comp_a)
            db.refresh(self.lead_a)
            db.refresh(self.lead_a2)

        token_a, _ = create_access_token(
            user_id=self.user_a.id,
            email=self.user_a.email,
        )
        token_b, _ = create_access_token(
            user_id=self.user_b.id,
            email=self.user_b.email,
        )
        self.headers_a = {"Authorization": f"Bearer {token_a}"}
        self.headers_b = {"Authorization": f"Bearer {token_b}"}

        app = FastAPI()
        app.include_router(conversations_router)
        app.include_router(agent_router)

        def override_get_db():
            with Session(self.engine) as db:
                yield db

        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)

    def test_additive_indexes_exist_on_conversations(self) -> None:
        inspector = inspect(self.engine)
        index_names = {idx["name"] for idx in inspector.get_indexes("conversations")}
        self.assertIn("ix_conversations_user_lead_created", index_names)
        self.assertIn("ix_conversations_user_company_created", index_names)

    def test_verbatim_evidence_verification_filters_fabricated_quotes(self) -> None:
        transcript = "Buyer said: We love the automated follow-ups and want a Q1 pilot."
        verified = verify_grounding_evidence(
            [
                "We love the automated follow-ups",
                "Completely invented quote never spoken",
                "want a Q1 pilot",
            ],
            [transcript],
        )
        self.assertEqual(
            verified,
            ["We love the automated follow-ups", "want a Q1 pilot"],
        )
        self.assertEqual(
            verify_grounding_evidence(["Totally fabricated quote"], [transcript]),
            [],
        )

    def test_in_place_reanalysis_preserves_transcript_summary_action_items_and_hubspot_fields(
        self,
    ) -> None:
        original_transcript = (
            "Buyer: We are concerned about pricing tiers, though we liked the live demo."
        )
        with Session(self.engine) as db:
            existing_conv = Conversation(
                user_id=self.user_a.id,
                lead_id=self.lead_a.id,
                company_id=self.comp_a.id,
                title="HubSpot Synced Call",
                source_type="hubspot_call",
                hubspot_engagement_id="hs-call-9001",
                transcript_text=original_transcript,
                summary={
                    "executive_summary": "Original locked executive summary.",
                    "key_points": ["Discussed pricing tiers."],
                    "decisions_made": ["Follow up Thursday."],
                    "participant_takeaways": ["Liked live demo."],
                },
                intelligence={
                    "overall_sentiment": "Cautious",
                    "engagement_level": "Medium",
                    "key_topics": ["Pricing"],
                    "buying_signals": [],
                    "objections_or_risks": ["Pricing tiers"],
                    "pain_points": [],
                    "recommended_next_steps": ["Send tiered sheet"],
                },
            )
            existing_conv.action_items.append(
                ActionItem(
                    lead_id=self.lead_a.id,
                    description="Existing tracked task",
                    priority="HIGH",
                    status="OPEN",
                )
            )
            db.add(existing_conv)
            db.flush()

            # Also seed an unanalyzed HubSpot engagement (summary is None)
            raw_conv = Conversation(
                user_id=self.user_a.id,
                lead_id=self.lead_a2.id,
                company_id=self.comp_a.id,
                title="Raw HubSpot Meeting",
                source_type="hubspot_meeting",
                hubspot_engagement_id="hs-meet-4422",
                transcript_text="Buyer: Ready to launch the pilot on Monday if SLA looks good.",
                summary=None,
                intelligence=None,
            )
            db.add(raw_conv)
            db.commit()
            existing_id = existing_conv.id
            raw_id = raw_conv.id

        # 1. Enrich existing summarized conversation in-place
        enriched_intel = _rich_intelligence(
            sentiment="Neutral",
            confidence=0.81,
            interest="Medium",
            evidence=[
                "concerned about pricing tiers",
                "Fabricated non-existent quote",
            ],
        )
        with patch(
            "app.routers.conversations.generate_structured_response",
            return_value=enriched_intel,
        ):
            res = self.client.post(
                f"/api/conversations/{existing_id}/analyze",
                headers=self.headers_a,
            )
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()
        self.assertEqual(data["id"], existing_id)
        self.assertEqual(data["transcript_text"], original_transcript)
        self.assertEqual(data["hubspot_engagement_id"], "hs-call-9001")
        self.assertEqual(
            data["summary"]["executive_summary"],
            "Original locked executive summary.",
        )
        self.assertEqual(len(data["action_items"]), 1)
        self.assertEqual(data["action_items"][0]["description"], "Existing tracked task")
        self.assertEqual(data["intelligence"]["overall_sentiment"], "Neutral")
        self.assertEqual(data["intelligence"]["sentiment_confidence"], 0.81)
        self.assertEqual(
            data["intelligence"]["sentiment_evidence"],
            ["concerned about pricing tiers"],
        )

        # 2. Analyze raw HubSpot engagement in-place without duplicating
        raw_output = ConversationAnalysisOutput(
            summary=MeetingSummaryContent(
                executive_summary="Buyer ready to start pilot Monday.",
                key_points=["Pilot launch Monday."],
                decisions_made=["Send SLA."],
                participant_takeaways=["High commitment."],
            ),
            intelligence=_rich_intelligence(
                sentiment="Positive",
                confidence=0.92,
                interest="High",
                evidence=["Ready to launch the pilot on Monday"],
            ),
            action_items=[
                ExtractedActionItem(
                    description="Send SLA document before Monday",
                    priority="HIGH",
                )
            ],
        )
        with patch(
            "app.routers.conversations.generate_structured_response",
            return_value=raw_output,
        ):
            raw_res = self.client.post(
                f"/api/conversations/{raw_id}/analyze",
                headers=self.headers_a,
            )
        self.assertEqual(raw_res.status_code, 200, raw_res.text)
        raw_json = raw_res.json()
        self.assertEqual(raw_json["id"], raw_id)
        self.assertEqual(raw_json["hubspot_engagement_id"], "hs-meet-4422")
        self.assertEqual(raw_json["intelligence"]["overall_sentiment"], "Positive")
        self.assertEqual(len(raw_json["action_items"]), 1)

        with Session(self.engine) as db:
            total_count = (
                db.query(Conversation)
                .filter(Conversation.user_id == self.user_a.id)
                .count()
            )
            self.assertEqual(total_count, 2)

        # User B cannot re-analyze User A's conversation
        cross_res = self.client.post(
            f"/api/conversations/{existing_id}/analyze",
            headers=self.headers_b,
        )
        self.assertEqual(cross_res.status_code, 404)

    def test_sentiment_trends_legacy_cautious_and_coactive_ai_isolation(self) -> None:
        now = datetime.now(timezone.utc)
        with Session(self.engine) as db:
            # Lead A declining trend: Positive (day -5) -> Cautious (day -3) -> Negative (day -1)
            db.add_all(
                [
                    Conversation(
                        user_id=self.user_a.id,
                        lead_id=self.lead_a.id,
                        company_id=self.comp_a.id,
                        title="Call 1: Initial Pitch",
                        source_type="manual",
                        transcript_text="Buyer: Looks promising and fast.",
                        meeting_date=now - timedelta(days=5),
                        intelligence=_rich_intelligence(
                            sentiment="Positive",
                            confidence=0.9,
                            interest="High",
                            evidence=["Looks promising and fast."],
                        ).model_dump(mode="json"),
                    ),
                    Conversation(
                        user_id=self.user_a.id,
                        lead_id=self.lead_a.id,
                        company_id=self.comp_a.id,
                        title="Call 2: Legacy Cautious Review",
                        source_type="manual",
                        transcript_text="Buyer: Need more clarity on onboarding effort.",
                        meeting_date=now - timedelta(days=3),
                        intelligence={
                            "overall_sentiment": "Cautious",
                            "engagement_level": "Medium",
                            "key_topics": ["Onboarding"],
                            "buying_signals": [],
                            "objections_or_risks": ["Effort"],
                            "pain_points": [],
                            "recommended_next_steps": ["Clarify timeline"],
                        },
                    ),
                    Conversation(
                        user_id=self.user_a.id,
                        lead_id=self.lead_a.id,
                        company_id=self.comp_a.id,
                        title="Call 3: Budget Freeze",
                        source_type="manual",
                        transcript_text="Buyer: Budget is frozen and we are unhappy with support SLA.",
                        meeting_date=now - timedelta(days=1),
                        intelligence=_rich_intelligence(
                            sentiment="Negative",
                            confidence=0.86,
                            interest="Low",
                            evidence=["unhappy with support SLA"],
                        ).model_dump(mode="json"),
                    ),
                    # Lead A2 improving trend: Negative -> Positive
                    Conversation(
                        user_id=self.user_a.id,
                        lead_id=self.lead_a2.id,
                        company_id=self.comp_a.id,
                        title="Intro Objection",
                        source_type="manual",
                        transcript_text="Buyer: Not sure this fits our workflow.",
                        meeting_date=now - timedelta(days=4),
                        intelligence=_rich_intelligence(
                            sentiment="Negative",
                            confidence=0.75,
                            interest="Low",
                        ).model_dump(mode="json"),
                    ),
                    Conversation(
                        user_id=self.user_a.id,
                        lead_id=self.lead_a2.id,
                        company_id=self.comp_a.id,
                        title="Technical Win",
                        source_type="manual",
                        transcript_text="Buyer: Great API fit, let's proceed.",
                        meeting_date=now - timedelta(hours=6),
                        intelligence=_rich_intelligence(
                            sentiment="Positive",
                            confidence=0.95,
                            interest="High",
                        ).model_dump(mode="json"),
                    ),
                ]
            )
            db.commit()

        res = self.client.get(
            "/api/conversations/sentiment-analytics?scope=lead",
            headers=self.headers_a,
        )
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        summary = body["summary"]
        self.assertEqual(summary["analyzed_conversations"], 5)
        self.assertEqual(summary["positive_count"], 2)
        self.assertEqual(summary["cautious_count"], 1)
        self.assertEqual(summary["negative_count"], 2)
        self.assertEqual(summary["declining_groups"], 1)
        self.assertEqual(summary["improving_groups"], 1)

        trends_by_id = {grp["entity_id"]: grp for grp in body["trends"]}
        self.assertEqual(trends_by_id[self.lead_a.id]["trend_direction"], "declining")
        self.assertEqual(trends_by_id[self.lead_a.id]["latest_sentiment"], "Negative")
        self.assertEqual(trends_by_id[self.lead_a2.id]["trend_direction"], "improving")

        # User B receives zero sentiment data of User A
        res_b = self.client.get(
            "/api/conversations/sentiment-analytics",
            headers=self.headers_b,
        )
        self.assertEqual(res_b.status_code, 200)
        self.assertEqual(res_b.json()["summary"]["analyzed_conversations"], 0)
        self.assertEqual(res_b.json()["trends"], [])

        # Coactive AI proactive brief surfaces declining sentiment & confirmation-gated follow-up
        brief_res = self.client.get(
            "/api/ai/agent/proactive-brief",
            headers=self.headers_a,
        )
        self.assertEqual(brief_res.status_code, 200, brief_res.text)
        brief = brief_res.json()
        sentiment_alerts = [
            ins for ins in brief["insights"] if ins["category"] == "sentiment_alert"
        ]
        self.assertTrue(len(sentiment_alerts) >= 1)
        self.assertIn("Jordan Blake", sentiment_alerts[0]["title"])

        # Coactive AI chat prompt includes sentiment_overview and lead_sentiment_trends
        captured_prompts: list[str] = []

        def fake_gemini(prompt: str, _model):
            captured_prompts.append(prompt)
            return AgentChatGeminiOutput(
                reply="Jordan Blake's sentiment declined from Positive to Negative.",
                factual_highlights=["Latest call cited SLA concern (est. 86% confidence)."],
                recommended_next_steps=["Schedule recovery call with Jordan Blake."],
                suggested_questions=[],
                proposed_actions=[],
            )

        with patch(
            "app.services.coactive_agent.generate_structured_response",
            side_effect=fake_gemini,
        ):
            chat_res = self.client.post(
                "/api/ai/agent/chat",
                headers=self.headers_a,
                json={"message": "Explain Jordan Blake's sentiment trend"},
            )
        self.assertEqual(chat_res.status_code, 200, chat_res.text)
        self.assertEqual(len(captured_prompts), 1)
        self.assertIn("sentiment_overview", captured_prompts[0])
        self.assertIn("lead_sentiment_trends", captured_prompts[0])
        self.assertIn("unhappy with support SLA", captured_prompts[0])

        # Verify JSON context omits User B data completely
        ctx_line = [
            line
            for line in captured_prompts[0].splitlines()
            if line.startswith('{"user_name"')
        ]
        if ctx_line:
            parsed_ctx = json.loads(ctx_line[0])
            self.assertEqual(len(parsed_ctx["lead_sentiment_trends"]), 2)
