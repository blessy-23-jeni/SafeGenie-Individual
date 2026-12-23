import os
import unittest
from datetime import date
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.security import get_current_user
from app.database.connection import Base, get_db
from app.models.company import Company
from app.models.conversation import ActionItem, Conversation
from app.models.lead import Lead
from app.models.notification import Notification
from app.models.user import User
from app.routers.companies import router as companies_router
from app.routers.conversations import router as conversations_router
from app.routers.leads import router as leads_router
from app.schemas.conversations import (
    ConversationAnalysisOutput,
    ConversationIntelligenceContent,
    ExtractedActionItem,
    MeetingSummaryContent,
)
from app.services.gemini import GeminiConfigurationError, GeminiGenerationError


def _sample_analysis_output() -> ConversationAnalysisOutput:
    return ConversationAnalysisOutput(
        summary=MeetingSummaryContent(
            executive_summary="Reviewed SalesGenie CRM automation needs and Q1 rollout timeline.",
            key_points=[
                "Customer needs automated lead qualification.",
                "Integration with existing CRM data is top priority.",
            ],
            decisions_made=["Schedule technical walkthrough next Tuesday."],
            participant_takeaways=["CTO supports a 2-week pilot."],
        ),
        intelligence=ConversationIntelligenceContent(
            overall_sentiment="Positive",
            engagement_level="High",
            key_topics=["Lead scoring", "CRM sync", "Pilot timeline"],
            buying_signals=["Asked for pilot onboarding timeline."],
            objections_or_risks=["Concern around manual data cleanup."],
            pain_points=["Slow manual follow-ups after discovery calls."],
            recommended_next_steps=["Send pilot scope document by Friday."],
        ),
        action_items=[
            ExtractedActionItem(
                description="Send pilot scope document to buyer",
                owner="Account Executive",
                priority="HIGH",
                suggested_due_date=date(2026, 12, 10),
            ),
            ExtractedActionItem(
                description="Share security checklist",
                owner="Solutions Engineer",
                priority="MEDIUM",
                suggested_due_date=None,
            ),
        ],
    )


class ConversationApiTests(unittest.TestCase):
    def setUp(self) -> None:
        env_patcher = patch.dict(os.environ, {"HUBSPOT_ACCESS_TOKEN": ""})
        env_patcher.start()
        self.addCleanup(env_patcher.stop)

        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )

        @event.listens_for(self.engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record):
            dbapi_connection.isolation_level = None

        @event.listens_for(self.engine, "begin")
        def _emit_begin(conn):
            conn.exec_driver_sql("BEGIN")

        Base.metadata.create_all(self.engine)
        self.app = FastAPI()
        self.app.include_router(leads_router)
        self.app.include_router(companies_router)
        self.app.include_router(conversations_router)

        def override_get_db():
            with Session(self.engine) as db:
                yield db

        self.app.dependency_overrides[get_db] = override_get_db
        self.app.dependency_overrides[get_current_user] = lambda: User(
            id="test-user",
            full_name="Test User",
            email="test@example.com",
            password_hash="scrypt$unused",
            is_active=True,
        )
        self.client = TestClient(self.app)

    def tearDown(self) -> None:
        self.client.close()
        self.engine.dispose()

    def _create_lead_and_company(self) -> tuple[dict, dict]:
        lead_resp = self.client.post(
            "/api/leads/",
            json={
                "first_name": "Ari",
                "last_name": "Vance",
                "email": "ari@northstar.example",
                "company_name": "Northstar Analytics",
                "job_title": "CTO",
                "status": "QUALIFIED",
            },
        )
        self.assertEqual(lead_resp.status_code, 201, lead_resp.text)
        lead = lead_resp.json()
        comp_resp = self.client.get(f"/api/companies/{lead['company_id']}")
        self.assertEqual(comp_resp.status_code, 200, comp_resp.text)
        return lead, comp_resp.json()

    def test_analyze_persists_conversation_action_items_and_notification(self) -> None:
        lead, company = self._create_lead_and_company()
        output = _sample_analysis_output()

        with patch(
            "app.routers.conversations.generate_structured_response",
            return_value=output,
        ) as mock_gen:
            resp = self.client.post(
                "/api/conversations/analyze",
                json={
                    "title": "Discovery Call with Northstar",
                    "transcript_text": (
                        "Rep: Thanks for joining today. "
                        "Ari: We need faster lead scoring and CRM follow-ups for our Q1 pilot."
                    ),
                    "source_type": "manual",
                    "lead_id": lead["id"],
                    "company_id": company["id"],
                },
            )

        self.assertEqual(resp.status_code, 201, resp.text)
        mock_gen.assert_called_once()
        prompt_arg, schema_arg = mock_gen.call_args.args
        self.assertEqual(schema_arg, ConversationAnalysisOutput)
        self.assertIn("Northstar Analytics", prompt_arg)
        self.assertIn("Ari Vance", prompt_arg)

        data = resp.json()
        self.assertEqual(data["title"], "Discovery Call with Northstar")
        self.assertEqual(data["lead_id"], lead["id"])
        self.assertEqual(data["company_id"], company["id"])
        self.assertEqual(data["summary"]["executive_summary"], output.summary.executive_summary)
        self.assertEqual(data["intelligence"]["overall_sentiment"], "Positive")
        self.assertEqual(len(data["action_items"]), 2)
        self.assertEqual(data["action_items"][0]["status"], "OPEN")
        self.assertEqual(data["action_items"][0]["priority"], "HIGH")
        self.assertEqual(data["action_items"][0]["lead_id"], lead["id"])

        with Session(self.engine) as db:
            saved_conv = db.query(Conversation).filter(Conversation.id == data["id"]).first()
            self.assertIsNotNone(saved_conv)
            saved_items = db.query(ActionItem).filter(ActionItem.conversation_id == data["id"]).all()
            self.assertEqual(len(saved_items), 2)
            notif = (
                db.query(Notification)
                .filter(
                    Notification.event_type == "CONVERSATION_ANALYZED",
                    Notification.related_id == data["id"],
                )
                .first()
            )
            self.assertIsNotNone(notif)

    def test_list_filters_and_detail_endpoints(self) -> None:
        lead, company = self._create_lead_and_company()
        other_lead_resp = self.client.post(
            "/api/leads/",
            json={
                "first_name": "Sam",
                "last_name": "Reed",
                "email": "sam@otherco.example",
                "company_name": "OtherCo",
                "status": "NEW",
            },
        )
        other_lead = other_lead_resp.json()

        with patch(
            "app.routers.conversations.generate_structured_response",
            return_value=_sample_analysis_output(),
        ):
            c1 = self.client.post(
                "/api/conversations/analyze",
                json={
                    "title": "Northstar Sync",
                    "transcript_text": "Discussed Northstar integration requirements in detail.",
                    "lead_id": lead["id"],
                },
            ).json()
            c2 = self.client.post(
                "/api/conversations/analyze",
                json={
                    "title": "OtherCo Call",
                    "transcript_text": "Discussed OtherCo onboarding timeline and licensing.",
                    "lead_id": other_lead["id"],
                },
            ).json()

        all_resp = self.client.get("/api/conversations/")
        self.assertEqual(all_resp.status_code, 200)
        self.assertEqual(len(all_resp.json()), 2)

        by_lead = self.client.get(f"/api/conversations/?lead_id={lead['id']}")
        self.assertEqual(by_lead.status_code, 200)
        self.assertEqual([item["id"] for item in by_lead.json()], [c1["id"]])

        by_company = self.client.get(f"/api/conversations/?company_id={company['id']}")
        self.assertEqual(by_company.status_code, 200)
        self.assertEqual([item["id"] for item in by_company.json()], [c1["id"]])

        detail = self.client.get(f"/api/conversations/{c2['id']}")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["title"], "OtherCo Call")

        missing = self.client.get("/api/conversations/nonexistent-id")
        self.assertEqual(missing.status_code, 404)

    def test_update_action_item_fields_and_validation(self) -> None:
        with patch(
            "app.routers.conversations.generate_structured_response",
            return_value=_sample_analysis_output(),
        ):
            created = self.client.post(
                "/api/conversations/analyze",
                json={
                    "title": "Standalone Review",
                    "transcript_text": "Reviewed roadmap and next milestones for delivery.",
                },
            ).json()

        item_id = created["action_items"][0]["id"]
        patch_resp = self.client.patch(
            f"/api/conversations/action-items/{item_id}",
            json={
                "status": "COMPLETED",
                "owner": "Lead AE",
                "priority": "LOW",
                "due_date": "2026-12-20",
                "description": "Updated pilot scope sent to buyer",
            },
        )
        self.assertEqual(patch_resp.status_code, 200, patch_resp.text)
        updated = patch_resp.json()
        self.assertEqual(updated["status"], "COMPLETED")
        self.assertEqual(updated["owner"], "Lead AE")
        self.assertEqual(updated["priority"], "LOW")
        self.assertEqual(updated["due_date"], "2026-12-20")
        self.assertEqual(updated["description"], "Updated pilot scope sent to buyer")

        invalid_status = self.client.patch(
            f"/api/conversations/action-items/{item_id}",
            json={"status": "ARCHIVED"},
        )
        self.assertEqual(invalid_status.status_code, 422)

        missing_item = self.client.patch(
            "/api/conversations/action-items/missing-item-id",
            json={"status": "IN_PROGRESS"},
        )
        self.assertEqual(missing_item.status_code, 404)

    def test_invalid_lead_and_company_references_return_clean_errors(self) -> None:
        lead, _ = self._create_lead_and_company()
        other_company = Company(user_id="test-user", company_name="Unrelated Co")
        with Session(self.engine) as db:
            db.add(other_company)
            db.commit()
            db.refresh(other_company)

        missing_lead = self.client.post(
            "/api/conversations/analyze",
            json={
                "title": "Bad Lead",
                "transcript_text": "Transcript with missing lead reference.",
                "lead_id": "missing-lead-id",
            },
        )
        self.assertEqual(missing_lead.status_code, 404)

        missing_company = self.client.post(
            "/api/conversations/analyze",
            json={
                "title": "Bad Company",
                "transcript_text": "Transcript with missing company reference.",
                "company_id": "missing-company-id",
            },
        )
        self.assertEqual(missing_company.status_code, 404)

        mismatched = self.client.post(
            "/api/conversations/analyze",
            json={
                "title": "Mismatched Lead Company",
                "transcript_text": "Transcript with mismatched lead and company.",
                "lead_id": lead["id"],
                "company_id": other_company.id,
            },
        )
        self.assertEqual(mismatched.status_code, 400)

    def test_gemini_errors_are_sanitized(self) -> None:
        with patch(
            "app.routers.conversations.generate_structured_response",
            side_effect=GeminiConfigurationError("missing secret key"),
        ):
            unconfigured = self.client.post(
                "/api/conversations/analyze",
                json={
                    "title": "No Key",
                    "transcript_text": "Testing missing Gemini configuration handling.",
                },
            )
        self.assertEqual(unconfigured.status_code, 503)
        self.assertIn("GEMINI_API_KEY", unconfigured.json()["detail"])

        with patch(
            "app.routers.conversations.generate_structured_response",
            side_effect=GeminiGenerationError(
                "Gemini is temporarily unavailable. Try again later."
            ),
        ):
            upstream_fail = self.client.post(
                "/api/conversations/analyze",
                json={
                    "title": "Upstream Fail",
                    "transcript_text": "Testing upstream Gemini error handling.",
                },
            )
        self.assertEqual(upstream_fail.status_code, 502)
        self.assertEqual(
            upstream_fail.json()["detail"],
            "Gemini is temporarily unavailable. Try again later.",
        )


if __name__ == "__main__":
    unittest.main()
