import os
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.security import get_current_user
from app.database.connection import Base, get_db
from app.models.ai_artifact import AIArtifact
from app.models.company import Company
from app.models.conversation import Conversation
from app.models.lead import Lead
from app.models.user import User
from app.routers.conversations import router as conversations_router
from app.routers.dashboard import router as dashboard_router
from app.routers.leads import router as leads_router
from app.schemas.conversations import (
    ConversationAnalysisOutput,
    ConversationIntelligenceContent,
    MeetingSummaryContent,
)


class DashboardMilestone4Tests(unittest.TestCase):
    def setUp(self) -> None:
        env_patcher = patch.dict(os.environ, {"HUBSPOT_ACCESS_TOKEN": ""})
        env_patcher.start()
        self.addCleanup(env_patcher.stop)

        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.app = FastAPI()
        self.app.include_router(dashboard_router)
        self.app.include_router(leads_router)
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

    def test_missing_kpis_sales_pipeline_and_unavailable_field_honesty(self) -> None:
        now = datetime.utcnow()
        with Session(self.engine) as db:
            company = Company(
                user_id="test-user",
                company_name="Northstar Data Works",
                industry="Software",
                website="https://northstar.example",
                employee_count=250,
            )
            db.add(company)
            db.flush()

            leads = [
                Lead(
                    user_id="test-user",
                    first_name="A",
                    last_name="New",
                    email="a@example.com",
                    company_name=company.company_name,
                    company_id=company.id,
                    status="NEW",
                    created_at=now,
                ),
                Lead(
                    user_id="test-user",
                    first_name="B",
                    last_name="Contacted",
                    email="b@example.com",
                    company_name=company.company_name,
                    company_id=company.id,
                    status="CONTACTED",
                    created_at=now,
                ),
                Lead(
                    user_id="test-user",
                    first_name="C",
                    last_name="Qualified",
                    email="c@example.com",
                    company_name=company.company_name,
                    company_id=company.id,
                    job_title="VP of Sales",
                    status="QUALIFIED",
                    created_at=now,
                ),
                Lead(
                    user_id="test-user",
                    first_name="D",
                    last_name="Converted",
                    email="d@example.com",
                    company_name=company.company_name,
                    company_id=company.id,
                    job_title="Director of RevOps",
                    status="CONVERTED",
                    created_at=now,
                ),
            ]
            db.add_all(leads)
            db.commit()

        resp = self.client.get("/api/dashboard/")
        self.assertEqual(resp.status_code, 200, resp.text)
        data = resp.json()

        self.assertEqual(data["total_leads"], 4)
        self.assertEqual(data["converted_leads"], 1)
        self.assertEqual(data["conversion_rate"], 25.0)
        self.assertIsNone(data["pipeline_value"])
        self.assertIsNone(data["average_response_time_hours"])
        self.assertIsNone(data["average_sales_cycle_days"])
        self.assertIn("deal", data["pipeline_value_note"].lower())

        stages = {item["stage"]: item for item in data["sales_pipeline"]}
        self.assertEqual(
            list(stages.keys()),
            ["New Leads", "Qualified", "Proposal", "Negotiation", "Closed Won"],
        )
        self.assertEqual(stages["New Leads"]["count"], 1)
        self.assertTrue(stages["New Leads"]["supported"])
        self.assertEqual(stages["Qualified"]["count"], 1)
        self.assertTrue(stages["Qualified"]["supported"])
        self.assertEqual(stages["Proposal"]["count"], 0)
        self.assertTrue(stages["Proposal"]["supported"])
        self.assertEqual(stages["Negotiation"]["count"], 0)
        self.assertTrue(stages["Negotiation"]["supported"])
        self.assertEqual(stages["Closed Won"]["count"], 1)
        self.assertTrue(stages["Closed Won"]["supported"])
        self.assertEqual(data["pipeline_unmapped_contacted"], 1)

    def test_date_filtering_and_followup_recommendations_priority(self) -> None:
        today = datetime.utcnow().date()
        old_dt = datetime.utcnow() - timedelta(days=400)
        recent_dt = datetime.utcnow() - timedelta(days=1)

        with Session(self.engine) as db:
            company = Company(
                user_id="test-user",
                company_name="Summit Cloud",
                industry="SaaS",
                website="https://summit.example",
                employee_count=300,
                technologies="Python, React",
                business_needs="Pipeline automation",
            )
            db.add(company)
            db.flush()

            old_lead = Lead(
                user_id="test-user",
                first_name="Old",
                last_name="Lead",
                email="old@summit.example",
                company_name=company.company_name,
                company_id=company.id,
                status="NEW",
                created_at=old_dt,
            )
            recent_hot = Lead(
                user_id="test-user",
                first_name="Priya",
                last_name="Nair",
                email="priya@summit.example",
                company_name=company.company_name,
                company_id=company.id,
                job_title="Chief Revenue Officer",
                status="QUALIFIED",
                notes="Requested technical walkthrough next week.",
                created_at=recent_dt,
            )
            recent_converted = Lead(
                user_id="test-user",
                first_name="Alex",
                last_name="Morgan",
                email="alex@summit.example",
                company_name=company.company_name,
                company_id=company.id,
                status="CONVERTED",
                created_at=recent_dt,
            )
            db.add_all([old_lead, recent_hot, recent_converted])
            db.flush()

            db.add(
                AIArtifact(
                    user_id="test-user",
                    lead_id=recent_hot.id,
                    artifact_type="OUTREACH_RECOMMENDATION",
                    input_data={"lead_id": recent_hot.id},
                    output_data={
                        "recommended_channel": "Email",
                        "suggested_approach": "Reference requested walkthrough and enterprise integration fit.",
                        "personalized_message_strategy": "Share technical onboarding checklist.",
                        "recommended_next_action": "Send calendar invite for walkthrough.",
                        "engagement_improvement_suggestions": ["Keep CTA concise"],
                    },
                    created_at=datetime.now(timezone.utc),
                )
            )
            db.commit()

        invalid = self.client.get(
            f"/api/dashboard/?start_date={today.isoformat()}&end_date={(today - timedelta(days=5)).isoformat()}"
        )
        self.assertEqual(invalid.status_code, 400)

        filtered = self.client.get(
            f"/api/dashboard/?start_date={(today - timedelta(days=7)).isoformat()}&end_date={today.isoformat()}"
        )
        self.assertEqual(filtered.status_code, 200, filtered.text)
        body = filtered.json()
        self.assertEqual(body["total_leads"], 2)
        self.assertEqual(body["converted_leads"], 1)
        self.assertEqual(body["conversion_rate"], 50.0)
        self.assertEqual(len(body["followup_recommendations"]), 1)
        rec = body["followup_recommendations"][0]
        self.assertEqual(rec["lead_name"], "Priya Nair")
        self.assertEqual(rec["recommended_channel"], "Email")
        self.assertIn(rec["priority"], {"High", "Medium", "Low"})
        self.assertEqual(
            rec["recommended_next_action"],
            "Send calendar invite for walkthrough.",
        )

    def test_proposal_negotiation_pipeline_value_response_time_sales_cycle_and_date_filters(
        self,
    ) -> None:
        now = datetime.utcnow()

        def create_lead_api(payload: dict) -> dict:
            res = self.client.post("/api/leads/", json=payload)
            self.assertEqual(res.status_code, 201, res.text)
            return res.json()

        lead_new = create_lead_api(
            {
                "first_name": "Maya",
                "last_name": "Lin",
                "email": "maya@northstar.example",
                "company_name": "Northstar Corp",
                "status": "NEW",
                "deal_value": 12000,
            }
        )
        lead_proposal = create_lead_api(
            {
                "first_name": "Omar",
                "last_name": "Farooq",
                "email": "omar@northstar.example",
                "company_name": "Northstar Corp",
                "status": "PROPOSAL",
                "deal_value": 25000,
            }
        )
        lead_negotiation = create_lead_api(
            {
                "first_name": "Elena",
                "last_name": "Vance",
                "email": "elena@northstar.example",
                "company_name": "Northstar Corp",
                "status": "NEGOTIATION",
                "deal_value": 18000,
            }
        )
        lead_old_converted = create_lead_api(
            {
                "first_name": "Legacy",
                "last_name": "Customer",
                "email": "legacy@northstar.example",
                "company_name": "Northstar Corp",
                "status": "CONVERTED",
                "deal_value": 50000,
            }
        )

        # Backdate lead_new by 6 hours and lead_proposal by 10 days before transitions
        with Session(self.engine) as db:
            db.query(Lead).filter(Lead.id == lead_new["id"]).update(
                {"created_at": now - timedelta(hours=6)}
            )
            db.query(Lead).filter(Lead.id == lead_proposal["id"]).update(
                {"created_at": now - timedelta(days=10)}
            )
            db.query(Lead).filter(Lead.id == lead_old_converted["id"]).update(
                {"created_at": now - timedelta(days=90)}
            )
            db.commit()

        # Verify initial stages & open pipeline value (excludes CONVERTED 50000)
        initial_dash = self.client.get("/api/dashboard/").json()
        initial_stages = {s["stage"]: s for s in initial_dash["sales_pipeline"]}
        self.assertEqual(initial_stages["New Leads"]["count"], 1)
        self.assertEqual(initial_stages["Proposal"]["count"], 1)
        self.assertEqual(initial_stages["Negotiation"]["count"], 1)
        self.assertEqual(initial_stages["Closed Won"]["count"], 1)
        self.assertEqual(initial_dash["pipeline_value"], 55000.0)
        self.assertIsNone(initial_dash["average_response_time_hours"])
        self.assertIsNone(initial_dash["average_sales_cycle_days"])

        # Transition lead_new -> CONTACTED (tracks first_response_at)
        patch_resp = self.client.patch(
            f"/api/leads/{lead_new['id']}", json={"status": "CONTACTED"}
        )
        self.assertEqual(patch_resp.status_code, 200, patch_resp.text)
        self.assertIsNotNone(patch_resp.json()["first_response_at"])

        # Transition lead_proposal -> CONVERTED (tracks converted_at)
        convert_resp = self.client.patch(
            f"/api/leads/{lead_proposal['id']}", json={"status": "CONVERTED"}
        )
        self.assertEqual(convert_resp.status_code, 200, convert_resp.text)
        self.assertIsNotNone(convert_resp.json()["converted_at"])

        # Also test manual conversation logs first_response_at on a NEW lead
        lead_conv = create_lead_api(
            {
                "first_name": "Sam",
                "last_name": "Kerr",
                "email": "sam@northstar.example",
                "company_name": "Northstar Corp",
                "status": "NEW",
                "deal_value": 10000,
            }
        )
        with Session(self.engine) as db:
            db.query(Lead).filter(Lead.id == lead_conv["id"]).update(
                {"created_at": now - timedelta(hours=2)}
            )
            db.commit()

        mocked_analysis = ConversationAnalysisOutput(
            summary=MeetingSummaryContent(
                executive_summary="Intro call",
                key_points=["Discussed timeline"],
                decisions_made=[],
                participant_takeaways=[],
            ),
            intelligence=ConversationIntelligenceContent(
                overall_sentiment="Positive",
                engagement_level="High",
                key_topics=["Onboarding"],
                buying_signals=["Requested pricing"],
                objections_or_risks=[],
                pain_points=[],
                recommended_next_steps=["Send quote"],
            ),
            action_items=[],
        )
        with patch(
            "app.routers.conversations.generate_structured_response",
            return_value=mocked_analysis,
        ):
            conv_res = self.client.post(
                "/api/conversations/analyze",
                json={
                    "title": "Intro Call",
                    "transcript_text": "Discussed timeline and quote.",
                    "lead_id": lead_conv["id"],
                    "source_type": "manual",
                },
            )
        self.assertEqual(conv_res.status_code, 201, conv_res.text)

        updated_dash = self.client.get("/api/dashboard/").json()
        # Open pipeline now: lead_new (12000) + lead_negotiation (18000) + lead_conv (10000) = 40000
        self.assertEqual(updated_dash["pipeline_value"], 40000.0)
        # Avg response time: ~6h and ~2h => ~4.0 hrs
        self.assertIsNotNone(updated_dash["average_response_time_hours"])
        self.assertAlmostEqual(updated_dash["average_response_time_hours"], 4.0, delta=0.5)
        # Avg sales cycle: only lead_proposal has converted_at (~10.0 days); legacy_converted excluded cleanly
        self.assertIsNotNone(updated_dash["average_sales_cycle_days"])
        self.assertAlmostEqual(updated_dash["average_sales_cycle_days"], 10.0, delta=0.5)

        # Date range filter covering only the last 3 days excludes lead_proposal (10d) and legacy_converted (90d)
        recent_dash = self.client.get(
            f"/api/dashboard/?start_date={(now.date() - timedelta(days=3)).isoformat()}&end_date={now.date().isoformat()}"
        ).json()
        self.assertEqual(recent_dash["pipeline_value"], 40000.0)
        self.assertIsNone(recent_dash["average_sales_cycle_days"])

        # Moving CONVERTED back to NEGOTIATION clears converted_at cleanly
        reopen_resp = self.client.patch(
            f"/api/leads/{lead_proposal['id']}", json={"status": "NEGOTIATION"}
        )
        self.assertEqual(reopen_resp.status_code, 200)
        self.assertIsNone(reopen_resp.json()["converted_at"])

    def test_reuses_valid_conversation_engagements_for_average_response_time(
        self,
    ) -> None:
        now = datetime.utcnow()
        with Session(self.engine) as db:
            lead_valid_hs = Lead(
                user_id="test-user",
                first_name="HubSpot",
                last_name="Meeting",
                email="hs.meeting@example.com",
                company_name="Engage Co",
                status="NEW",
                created_at=now - timedelta(hours=10),
            )
            lead_manual = Lead(
                user_id="test-user",
                first_name="Manual",
                last_name="Call",
                email="manual.call@example.com",
                company_name="Engage Co",
                status="NEW",
                created_at=now - timedelta(hours=10),
            )
            lead_pre_sync = Lead(
                user_id="test-user",
                first_name="PreSync",
                last_name="Call",
                email="presync@example.com",
                company_name="Engage Co",
                status="NEW",
                created_at=now - timedelta(hours=2),
            )
            db.add_all([lead_valid_hs, lead_manual, lead_pre_sync])
            db.flush()

            db.add_all(
                [
                    # HubSpot meeting 5h after lead creation -> 5.0 hrs
                    Conversation(
                        user_id="test-user",
                        lead_id=lead_valid_hs.id,
                        title="HS Discovery",
                        source_type="hubspot_meeting",
                        transcript_text="Discovery meeting notes",
                        meeting_date=(now - timedelta(hours=5)).replace(
                            tzinfo=timezone.utc
                        ),
                        created_at=now.replace(tzinfo=timezone.utc),
                    ),
                    # Manual call 3h after lead creation -> 3.0 hrs
                    Conversation(
                        user_id="test-user",
                        lead_id=lead_manual.id,
                        title="Manual Call",
                        source_type="manual",
                        transcript_text="Initial call notes",
                        meeting_date=(now - timedelta(hours=7)).replace(
                            tzinfo=timezone.utc
                        ),
                        created_at=now.replace(tzinfo=timezone.utc),
                    ),
                    # Pre-creation HubSpot call must be ignored even though synced later
                    Conversation(
                        user_id="test-user",
                        lead_id=lead_pre_sync.id,
                        title="Old HS Call",
                        source_type="hubspot_call",
                        transcript_text="Old pre-sync call",
                        meeting_date=(now - timedelta(days=2)).replace(
                            tzinfo=timezone.utc
                        ),
                        created_at=now.replace(tzinfo=timezone.utc),
                    ),
                ]
            )
            db.commit()

        dash = self.client.get("/api/dashboard/").json()
        self.assertIsNotNone(dash["average_response_time_hours"])
        self.assertAlmostEqual(dash["average_response_time_hours"], 4.0, delta=0.1)


if __name__ == "__main__":
    unittest.main()
