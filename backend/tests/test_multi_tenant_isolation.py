import os
import unittest
from datetime import date, datetime, timezone
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.database.connection import Base, get_db
from app.database.migrations import migrate_additive_columns
from app.models.ai_artifact import AIArtifact
from app.models.company import Company
from app.models.conversation import Conversation
from app.models.lead import Lead
from app.models.notification import Notification
from app.models.sales_dataset import UploadedSalesDataset
from app.routers.ai import router as ai_router
from app.routers.auth import router as auth_router
from app.routers.companies import router as companies_router
from app.routers.conversations import router as conversations_router
from app.routers.dashboard import router as dashboard_router
from app.routers.hubspot import router as hubspot_router
from app.routers.leads import router as leads_router
from app.routers.notifications import router as notifications_router
from app.routers.sales import router as sales_router
from app.schemas.ai import (
    CompanyAnalysisContent,
    EmailDraftContent,
    LeadInsightContent,
    OutreachRecommendationContent,
)
from app.schemas.conversations import (
    ConversationAnalysisOutput,
    ConversationIntelligenceContent,
    ExtractedActionItem,
    MeetingSummaryContent,
)


def _mock_http_response(status_code: int, payload: dict) -> MagicMock:
    resp = MagicMock()
    resp.status_code = status_code
    resp.headers = {}
    resp.json.return_value = payload
    return resp


class MultiTenantIsolationTests(unittest.TestCase):
    def setUp(self) -> None:
        env_patcher = patch.dict(
            os.environ,
            {
                "JWT_SECRET_KEY": "multi-tenant-isolation-test-secret-0123456789",
                "JWT_EXPIRE_MINUTES": "60",
            },
        )
        env_patcher.start()
        self.addCleanup(env_patcher.stop)

        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)

        self.app = FastAPI()
        for router in (
            auth_router,
            leads_router,
            companies_router,
            dashboard_router,
            ai_router,
            conversations_router,
            hubspot_router,
            notifications_router,
            sales_router,
        ):
            self.app.include_router(router)

        def override_get_db():
            with Session(self.engine) as db:
                yield db

        self.app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(self.app)

    def tearDown(self) -> None:
        self.client.close()
        self.engine.dispose()

    def _register_user(self, full_name: str, email: str) -> dict[str, str]:
        resp = self.client.post(
            "/api/auth/register",
            json={
                "full_name": full_name,
                "email": email,
                "password": "Password123!",
                "confirm_password": "Password123!",
            },
        )
        self.assertEqual(resp.status_code, 201, resp.text)
        body = resp.json()
        return {
            "user_id": body["user"]["id"],
            "token": body["access_token"],
            "headers": {"Authorization": f"Bearer {body['access_token']}"},
        }

    def test_same_company_and_lead_email_allowed_across_users_and_404_cross_user_access(
        self,
    ) -> None:
        user_a = self._register_user("Alice Owner", "alice@tenant.example")
        user_b = self._register_user("Bob Owner", "bob@tenant.example")

        # User A creates a company and a lead
        comp_a_resp = self.client.post(
            "/api/companies/",
            headers=user_a["headers"],
            json={"company_name": "Acme Cloud", "industry": "SaaS"},
        )
        self.assertEqual(comp_a_resp.status_code, 201, comp_a_resp.text)
        comp_a = comp_a_resp.json()

        lead_a_resp = self.client.post(
            "/api/leads/",
            headers=user_a["headers"],
            json={
                "first_name": "Alex",
                "last_name": "Rivera",
                "email": "shared.contact@acme.example",
                "company_name": "Acme Cloud",
                "status": "QUALIFIED",
                "deal_value": 50000.0,
            },
        )
        self.assertEqual(lead_a_resp.status_code, 201, lead_a_resp.text)
        lead_a = lead_a_resp.json()

        # Duplicate within User A is still rejected
        dup_a_comp = self.client.post(
            "/api/companies/",
            headers=user_a["headers"],
            json={"company_name": "acme cloud"},
        )
        self.assertEqual(dup_a_comp.status_code, 409)

        dup_a_lead = self.client.post(
            "/api/leads/",
            headers=user_a["headers"],
            json={
                "first_name": "Alex",
                "last_name": "Dup",
                "email": "SHARED.CONTACT@acme.example",
                "company_name": "Acme Cloud",
            },
        )
        self.assertEqual(dup_a_lead.status_code, 409)

        # User B can create a company with the same name and lead with the same email
        comp_b_resp = self.client.post(
            "/api/companies/",
            headers=user_b["headers"],
            json={"company_name": "Acme Cloud", "industry": "FinTech"},
        )
        self.assertEqual(comp_b_resp.status_code, 201, comp_b_resp.text)
        comp_b = comp_b_resp.json()
        self.assertNotEqual(comp_a["id"], comp_b["id"])

        lead_b_resp = self.client.post(
            "/api/leads/",
            headers=user_b["headers"],
            json={
                "first_name": "Alex",
                "last_name": "BobContact",
                "email": "shared.contact@acme.example",
                "company_name": "Acme Cloud",
                "status": "NEW",
                "deal_value": 12000.0,
            },
        )
        self.assertEqual(lead_b_resp.status_code, 201, lead_b_resp.text)
        lead_b = lead_b_resp.json()
        self.assertNotEqual(lead_a["id"], lead_b["id"])

        # Each user lists only their own records
        leads_a = self.client.get("/api/leads/", headers=user_a["headers"]).json()
        leads_b = self.client.get("/api/leads/", headers=user_b["headers"]).json()
        self.assertEqual([item["id"] for item in leads_a], [lead_a["id"]])
        self.assertEqual([item["id"] for item in leads_b], [lead_b["id"]])

        comps_a = self.client.get("/api/companies/", headers=user_a["headers"]).json()
        comps_b = self.client.get("/api/companies/", headers=user_b["headers"]).json()
        self.assertEqual([item["id"] for item in comps_a], [comp_a["id"]])
        self.assertEqual([item["id"] for item in comps_b], [comp_b["id"]])

        # Cross-user ID access returns 404 across leads and companies
        self.assertEqual(
            self.client.get(
                f"/api/leads/{lead_a['id']}", headers=user_b["headers"]
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/leads/{lead_a['id']}",
                headers=user_b["headers"],
                json={"status": "CONVERTED"},
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.delete(
                f"/api/leads/{lead_a['id']}", headers=user_b["headers"]
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.get(
                f"/api/companies/{comp_a['id']}", headers=user_b["headers"]
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.get(
                f"/api/companies/{comp_a['id']}/leads", headers=user_b["headers"]
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/companies/{comp_a['id']}",
                headers=user_b["headers"],
                json={"industry": "Hacked"},
            ).status_code,
            404,
        )

        # Dashboard isolation: pipeline value reflects only the authenticated user
        dash_a = self.client.get("/api/dashboard/", headers=user_a["headers"]).json()
        dash_b = self.client.get("/api/dashboard/", headers=user_b["headers"]).json()
        self.assertEqual(dash_a["total_leads"], 1)
        self.assertEqual(dash_a["pipeline_value"], 50000.0)
        self.assertEqual(dash_b["total_leads"], 1)
        self.assertEqual(dash_b["pipeline_value"], 12000.0)

        # Querying User A's company_id from User B's dashboard returns 404
        self.assertEqual(
            self.client.get(
                f"/api/dashboard/?company_id={comp_a['id']}",
                headers=user_b["headers"],
            ).status_code,
            404,
        )

    def test_legacy_null_owner_records_preserved_and_inaccessible_to_users(self) -> None:
        user_a = self._register_user("Alice LegacyTest", "alice.legacy@tenant.example")
        with Session(self.engine) as db:
            legacy_company = Company(user_id=None, company_name="Legacy Corp")
            db.add(legacy_company)
            db.flush()
            legacy_lead = Lead(
                user_id=None,
                first_name="Legacy",
                last_name="Lead",
                email="legacy@example.com",
                company_name="Legacy Corp",
                company_id=legacy_company.id,
                status="QUALIFIED",
                deal_value=99999.0,
            )
            db.add(legacy_lead)
            db.flush()
            legacy_conv = Conversation(
                user_id=None,
                lead_id=legacy_lead.id,
                company_id=legacy_company.id,
                title="Legacy Call",
                source_type="manual",
                transcript_text="Legacy notes",
            )
            legacy_notif = Notification(
                user_id=None,
                event_type="LEAD_ADDED",
                title="Legacy notif",
                message="Legacy message",
            )
            legacy_ds = UploadedSalesDataset(
                user_id=None,
                filename="legacy.csv",
                columns=["Sale_Date", "Product_Name", "Revenue"],
                rows=[{"Sale_Date": "2026-01-15", "Product_Name": "Old", "Revenue": "500"}],
            )
            db.add_all([legacy_conv, legacy_notif, legacy_ds])
            db.commit()
            legacy_lead_id = legacy_lead.id
            legacy_comp_id = legacy_company.id
            legacy_conv_id = legacy_conv.id
            legacy_notif_id = legacy_notif.id

        # User A sees none of the NULL-owner legacy records
        self.assertEqual(
            self.client.get("/api/leads/", headers=user_a["headers"]).json(), []
        )
        self.assertEqual(
            self.client.get("/api/companies/", headers=user_a["headers"]).json(), []
        )
        self.assertEqual(
            self.client.get("/api/conversations/", headers=user_a["headers"]).json(), []
        )
        self.assertEqual(
            self.client.get("/api/notifications/", headers=user_a["headers"]).json()[
                "notifications"
            ],
            [],
        )
        self.assertFalse(
            self.client.get("/api/sales/dashboard", headers=user_a["headers"]).json()[
                "uploaded"
            ]
        )
        self.assertEqual(
            self.client.get("/api/dashboard/", headers=user_a["headers"]).json()[
                "total_leads"
            ],
            0,
        )

        # Direct ID probes for legacy records return 404
        self.assertEqual(
            self.client.get(
                f"/api/leads/{legacy_lead_id}", headers=user_a["headers"]
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.get(
                f"/api/companies/{legacy_comp_id}", headers=user_a["headers"]
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.get(
                f"/api/conversations/{legacy_conv_id}", headers=user_a["headers"]
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/notifications/{legacy_notif_id}/read",
                headers=user_a["headers"],
            ).status_code,
            404,
        )

        # Legacy records remain intact in DB
        with Session(self.engine) as db:
            self.assertIsNotNone(db.get(Lead, legacy_lead_id))
            self.assertIsNotNone(db.get(Company, legacy_comp_id))
            self.assertIsNotNone(db.get(Conversation, legacy_conv_id))

    def test_conversations_ai_artifacts_and_notifications_isolated(self) -> None:
        user_a = self._register_user("Alice AI", "alice.ai@tenant.example")
        user_b = self._register_user("Bob AI", "bob.ai@tenant.example")

        lead_a = self.client.post(
            "/api/leads/",
            headers=user_a["headers"],
            json={
                "first_name": "Dana",
                "last_name": "White",
                "email": "dana@white.example",
                "company_name": "White Systems",
            },
        ).json()
        comp_a_id = lead_a["company_id"]

        conv_output = ConversationAnalysisOutput(
            summary=MeetingSummaryContent(
                executive_summary="Discussed security timeline.",
                key_points=["Security review next Tuesday"],
                decisions_made=["Proceed to PoC"],
                participant_takeaways=["Dana needs SOC2 report"],
            ),
            intelligence=ConversationIntelligenceContent(
                overall_sentiment="Positive",
                engagement_level="High",
                key_topics=["Security"],
                buying_signals=["PoC requested"],
                objections_or_risks=[],
                pain_points=["Manual reporting"],
                recommended_next_steps=["Send SOC2 package"],
            ),
            action_items=[
                ExtractedActionItem(
                    description="Send SOC2 package",
                    owner="Alice",
                    priority="HIGH",
                    suggested_due_date=date(2026, 12, 22),
                )
            ],
        )

        with patch(
            "app.routers.conversations.generate_structured_response",
            return_value=conv_output,
        ):
            conv_a_resp = self.client.post(
                "/api/conversations/analyze",
                headers=user_a["headers"],
                json={
                    "title": "Security Review",
                    "transcript_text": "Alice will send SOC2 package by Dec 22.",
                    "lead_id": lead_a["id"],
                },
            )
        self.assertEqual(conv_a_resp.status_code, 201, conv_a_resp.text)
        conv_a = conv_a_resp.json()
        item_a_id = conv_a["action_items"][0]["id"]

        with patch(
            "app.routers.ai.generate_structured_response",
            side_effect=[
                LeadInsightContent(
                    summary="Strong ICP match.",
                    potential_business_needs=["Automated reporting"],
                    qualification_insights=["Decision maker engaged"],
                    potential_sales_opportunities=["PoC expansion"],
                    possible_challenges=["Budget signoff"],
                    suggested_approach="Lead with SOC2 readiness.",
                    recommended_next_action="Share pricing deck",
                ),
                OutreachRecommendationContent(
                    recommended_channel="Email",
                    suggested_approach="Follow up on SOC2 package.",
                    personalized_message_strategy="Highlight compliance.",
                    recommended_next_action="Email Dana",
                    engagement_improvement_suggestions=["Keep concise"],
                ),
                EmailDraftContent(
                    subject="SOC2 Package",
                    body="Hi Dana, attached is our SOC2 package.",
                    call_to_action="Can we meet Thursday?",
                    follow_up_message="Follow up in 3 days.",
                ),
                CompanyAnalysisContent(
                    overview="White Systems overview.",
                    industry_analysis="Enterprise software.",
                    potential_business_needs=["Reporting"],
                    possible_customer_challenges=["Manual sync"],
                    potential_sales_opportunities=["Automation"],
                    recommended_next_actions=["Book intro"],
                    suggested_sales_approach="Lead with security automation.",
                ),
            ],
        ):
            self.assertEqual(
                self.client.post(
                    f"/api/ai/leads/{lead_a['id']}/insights",
                    headers=user_a["headers"],
                    json={},
                ).status_code,
                201,
            )
            self.assertEqual(
                self.client.post(
                    f"/api/ai/leads/{lead_a['id']}/recommendations",
                    headers=user_a["headers"],
                    json={},
                ).status_code,
                201,
            )
            draft_a = self.client.post(
                "/api/ai/outreach/emails",
                headers=user_a["headers"],
                json={"lead_id": lead_a["id"], "purpose": "Send SOC2"},
            ).json()
            self.assertEqual(
                self.client.post(
                    f"/api/ai/companies/{comp_a_id}/analyze",
                    headers=user_a["headers"],
                ).status_code,
                201,
            )
            self.assertEqual(
                self.client.post(
                    f"/api/ai/leads/{lead_a['id']}/score",
                    headers=user_a["headers"],
                    json={},
                ).status_code,
                201,
            )

        # User B cannot list, read, or mutate User A's conversations, action items, AI artifacts, or notifications
        self.assertEqual(
            self.client.get("/api/conversations/", headers=user_b["headers"]).json(), []
        )
        self.assertEqual(
            self.client.get(
                f"/api/conversations/{conv_a['id']}", headers=user_b["headers"]
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/conversations/action-items/{item_a_id}",
                headers=user_b["headers"],
                json={"status": "COMPLETED"},
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(
                "/api/conversations/analyze",
                headers=user_b["headers"],
                json={
                    "title": "Hijack",
                    "transcript_text": "Attempted cross-tenant link",
                    "lead_id": lead_a["id"],
                },
            ).status_code,
            404,
        )

        # User B AI endpoints reject User A's IDs with 404 and AI summary stays 0
        summary_b = self.client.get("/api/ai/summary", headers=user_b["headers"]).json()
        self.assertEqual(summary_b["total_leads"], 0)
        self.assertEqual(summary_b["email_drafts"], 0)
        self.assertEqual(summary_b["lead_scores"], 0)
        self.assertEqual(
            self.client.post(
                f"/api/ai/leads/{lead_a['id']}/score",
                headers=user_b["headers"],
                json={},
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.get(
                f"/api/ai/leads/{lead_a['id']}/insights", headers=user_b["headers"]
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(
                "/api/ai/outreach/emails",
                headers=user_b["headers"],
                json={"lead_id": lead_a["id"], "purpose": "Steal"},
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/ai/outreach/emails/{draft_a['draft_id']}",
                headers=user_b["headers"],
                json={
                    "subject": "Tampered",
                    "body": "Tampered body text.",
                    "call_to_action": "Reply now.",
                    "follow_up_message": "Follow up.",
                },
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.get(
                f"/api/ai/outreach/emails?lead_id={lead_a['id']}",
                headers=user_b["headers"],
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(
                f"/api/ai/companies/{comp_a_id}/analyze",
                headers=user_b["headers"],
            ).status_code,
            404,
        )

        # Notifications isolation
        notifs_a = self.client.get("/api/notifications/", headers=user_a["headers"]).json()
        notifs_b = self.client.get("/api/notifications/", headers=user_b["headers"]).json()
        self.assertGreater(notifs_a["unread_count"], 0)
        self.assertEqual(notifs_b["unread_count"], 0)
        notif_a_id = notifs_a["notifications"][0]["id"]
        self.assertEqual(
            self.client.patch(
                f"/api/notifications/{notif_a_id}/read", headers=user_b["headers"]
            ).status_code,
            404,
        )
        self.client.post("/api/notifications/read-all", headers=user_b["headers"])
        notifs_a_after = self.client.get(
            "/api/notifications/", headers=user_a["headers"]
        ).json()
        self.assertEqual(notifs_a_after["unread_count"], notifs_a["unread_count"])

    def test_bulk_imports_and_sales_datasets_isolated_per_user(self) -> None:
        user_a = self._register_user("Alice Import", "alice.import@tenant.example")
        user_b = self._register_user("Bob Import", "bob.import@tenant.example")

        lead_csv = (
            b"First Name,Last Name,Email,Company,Status\n"
            b"Sam,Taylor,sam.taylor@sharedimport.example,Shared Import Co,QUALIFIED\n"
        )
        for user_headers in (user_a["headers"], user_b["headers"]):
            preview = self.client.post(
                "/api/leads/bulk-import/preview",
                headers=user_headers,
                files={"file": ("leads.csv", lead_csv, "text/csv")},
            )
            self.assertEqual(preview.status_code, 200, preview.text)
            self.assertEqual(preview.json()["valid_count"], 1)
            self.assertEqual(preview.json()["duplicate_count"], 0)

            imported = self.client.post(
                "/api/leads/bulk-import",
                headers=user_headers,
                files={"file": ("leads.csv", lead_csv, "text/csv")},
            )
            self.assertEqual(imported.status_code, 200, imported.text)
            self.assertEqual(imported.json()["successful_count"], 1)

        company_csv = (
            b"Company Name,Industry,Contact Person,Email,Phone,Website,Employee Count,Location,Description,Technologies,Status\n"
            b"Bulk Orbit Inc,Software,Maya Lin,maya@bulkorbit.example,+1-555-0100,https://bulkorbit.example,50,Austin,B2B SaaS,Python,Active\n"
        )
        for user_headers in (user_a["headers"], user_b["headers"]):
            comp_import = self.client.post(
                "/api/companies/bulk-import",
                headers=user_headers,
                files={"file": ("companies.csv", company_csv, "text/csv")},
            )
            self.assertEqual(comp_import.status_code, 200, comp_import.text)
            self.assertEqual(comp_import.json()["successful_count"], 1)
            self.assertEqual(comp_import.json()["contacts_created"], 1)

        # Sales dataset isolation
        sales_csv_a = (
            b"Transaction_ID,Sale_Date,Product_Name,Revenue,Units_Sold\n"
            b"TX-A1,2026-01-10,Alpha Suite,1500,3\n"
            b"TX-A2,2026-02-10,Alpha Suite,2500,5\n"
        )
        sales_csv_b = (
            b"Transaction_ID,Sale_Date,Product_Name,Revenue,Units_Sold\n"
            b"TX-B1,2026-01-15,Beta Core,900,1\n"
        )
        up_a = self.client.post(
            "/api/sales/upload",
            headers=user_a["headers"],
            files={"file": ("alice_sales.csv", sales_csv_a, "text/csv")},
        )
        self.assertEqual(up_a.status_code, 200, up_a.text)
        self.assertEqual(up_a.json()["total_revenue"], 4000.0)

        # User B does not see User A's dataset
        dash_b_empty = self.client.get(
            "/api/sales/dashboard", headers=user_b["headers"]
        ).json()
        self.assertFalse(dash_b_empty["uploaded"])
        pred_b_empty = self.client.post(
            "/api/sales/predict",
            headers=user_b["headers"],
            json={"horizon_months": 3},
        ).json()
        self.assertFalse(pred_b_empty["uploaded"])

        # User B uploads own dataset and deletes only their own dataset
        up_b = self.client.post(
            "/api/sales/upload",
            headers=user_b["headers"],
            files={"file": ("bob_sales.csv", sales_csv_b, "text/csv")},
        )
        self.assertEqual(up_b.status_code, 200, up_b.text)
        self.assertEqual(up_b.json()["total_revenue"], 900.0)

        dash_a_after_b_upload = self.client.get(
            "/api/sales/dashboard", headers=user_a["headers"]
        ).json()
        self.assertEqual(dash_a_after_b_upload["dataset_name"], "alice_sales.csv")
        self.assertEqual(dash_a_after_b_upload["total_revenue"], 4000.0)

        del_b = self.client.delete("/api/sales/uploaded", headers=user_b["headers"]).json()
        self.assertTrue(del_b["removed"])
        self.assertFalse(
            self.client.get("/api/sales/dashboard", headers=user_b["headers"]).json()[
                "uploaded"
            ]
        )
        self.assertTrue(
            self.client.get("/api/sales/dashboard", headers=user_a["headers"]).json()[
                "uploaded"
            ]
        )

    def test_hubspot_pull_and_engagement_sync_isolated_per_user(self) -> None:
        user_a = self._register_user("Alice HS", "alice.hs@tenant.example")
        user_b = self._register_user("Bob HS", "bob.hs@tenant.example")

        def make_crm_session() -> MagicMock:
            session = MagicMock()
            session.__enter__.return_value = session
            session.get.side_effect = [
                _mock_http_response(
                    200,
                    {
                        "results": [
                            {
                                "id": "hs-comp-100",
                                "properties": {"name": "HubSpot Partner Co"},
                            }
                        ]
                    },
                ),
                _mock_http_response(
                    200,
                    {
                        "results": [
                            {
                                "id": "hs-ct-100",
                                "properties": {
                                    "firstname": "Pat",
                                    "lastname": "Lee",
                                    "email": "pat@partner.example",
                                },
                                "associations": {
                                    "companies": {"results": [{"id": "hs-comp-100"}]}
                                },
                            }
                        ]
                    },
                ),
            ]
            return session

        def make_eng_session() -> MagicMock:
            session = MagicMock()
            session.__enter__.return_value = session
            session.get.side_effect = [
                _mock_http_response(
                    200,
                    {
                        "results": [
                            {
                                "id": "hs-mtg-100",
                                "properties": {
                                    "hs_meeting_title": "Sync Kickoff",
                                    "hs_meeting_body": "Kickoff summary",
                                    "hs_meeting_start_time": "2026-12-01T15:00:00Z",
                                },
                                "associations": {
                                    "contacts": {"results": [{"id": "hs-ct-100"}]},
                                    "companies": {"results": [{"id": "hs-comp-100"}]},
                                },
                            }
                        ]
                    },
                ),
                _mock_http_response(200, {"results": []}),
                _mock_http_response(200, {"results": []}),
            ]
            return session

        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": "test-hs-token"}
        ), patch("app.services.hubspot.requests.Session", return_value=make_crm_session()):
            sync_a = self.client.post("/api/hubspot/sync/pull", headers=user_a["headers"])
        self.assertEqual(sync_a.status_code, 200, sync_a.text)
        self.assertEqual(sync_a.json()["leads_created"], 1)

        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": "test-hs-token"}
        ), patch("app.services.hubspot.requests.Session", return_value=make_eng_session()):
            eng_a = self.client.post(
                "/api/hubspot/engagements/pull", headers=user_a["headers"]
            )
        self.assertEqual(eng_a.status_code, 200, eng_a.text)
        self.assertEqual(eng_a.json()["conversations_created"], 1)

        # User B still sees nothing until User B pulls
        self.assertEqual(
            self.client.get("/api/leads/", headers=user_b["headers"]).json(), []
        )
        self.assertEqual(
            self.client.get("/api/conversations/", headers=user_b["headers"]).json(), []
        )

        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": "test-hs-token"}
        ), patch("app.services.hubspot.requests.Session", return_value=make_crm_session()):
            sync_b = self.client.post("/api/hubspot/sync/pull", headers=user_b["headers"])
        self.assertEqual(sync_b.status_code, 200, sync_b.text)
        self.assertEqual(sync_b.json()["companies_created"], 1)
        self.assertEqual(sync_b.json()["leads_created"], 1)

        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": "test-hs-token"}
        ), patch("app.services.hubspot.requests.Session", return_value=make_eng_session()):
            eng_b = self.client.post(
                "/api/hubspot/engagements/pull", headers=user_b["headers"]
            )
        self.assertEqual(eng_b.status_code, 200, eng_b.text)
        self.assertEqual(eng_b.json()["conversations_created"], 1)

        leads_a = self.client.get("/api/leads/", headers=user_a["headers"]).json()
        leads_b = self.client.get("/api/leads/", headers=user_b["headers"]).json()
        self.assertEqual(len(leads_a), 1)
        self.assertEqual(len(leads_b), 1)
        self.assertNotEqual(leads_a[0]["id"], leads_b[0]["id"])


class AdditiveTenantMigrationTests(unittest.TestCase):
    def test_migration_adds_user_id_replaces_global_uniqueness_and_preserves_null_rows(
        self,
    ) -> None:
        engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        with engine.begin() as conn:
            conn.execute(
                text(
                    """
                    CREATE TABLE companies (
                        id VARCHAR(36) PRIMARY KEY,
                        company_name VARCHAR(255) NOT NULL,
                        industry VARCHAR(120),
                        website VARCHAR(500),
                        company_size VARCHAR(50),
                        location VARCHAR(255),
                        description TEXT,
                        business_needs TEXT,
                        created_at DATETIME NOT NULL
                    )
                    """
                )
            )
            conn.execute(
                text(
                    "CREATE UNIQUE INDEX ix_companies_company_name "
                    "ON companies (company_name)"
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE leads (
                        id VARCHAR(36) PRIMARY KEY,
                        first_name VARCHAR(100) NOT NULL,
                        last_name VARCHAR(100) NOT NULL,
                        email VARCHAR(255) NOT NULL,
                        company_name VARCHAR(255) NOT NULL,
                        job_title VARCHAR(150),
                        status VARCHAR(50) NOT NULL,
                        notes TEXT,
                        created_at DATETIME NOT NULL
                    )
                    """
                )
            )
            conn.execute(
                text("CREATE UNIQUE INDEX ix_leads_email ON leads (email)")
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE conversations (
                        id VARCHAR(36) PRIMARY KEY,
                        title VARCHAR(255) NOT NULL,
                        source_type VARCHAR(50) NOT NULL,
                        transcript_text TEXT NOT NULL,
                        created_at DATETIME NOT NULL
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE ai_artifacts (
                        id VARCHAR(36) PRIMARY KEY,
                        lead_id VARCHAR(36),
                        artifact_type VARCHAR(50) NOT NULL,
                        input_data JSON NOT NULL,
                        output_data JSON NOT NULL,
                        created_at DATETIME NOT NULL
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE notifications (
                        id VARCHAR(36) PRIMARY KEY,
                        event_type VARCHAR(50) NOT NULL,
                        title VARCHAR(160) NOT NULL,
                        message TEXT NOT NULL,
                        is_read BOOLEAN NOT NULL,
                        created_at DATETIME NOT NULL
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE uploaded_sales_datasets (
                        id VARCHAR(36) PRIMARY KEY,
                        filename VARCHAR(255) NOT NULL,
                        sheet_name VARCHAR(255),
                        columns JSON NOT NULL,
                        rows JSON NOT NULL,
                        uploaded_at DATETIME NOT NULL
                    )
                    """
                )
            )
            conn.execute(
                text(
                    "INSERT INTO leads (id, first_name, last_name, email, company_name, status, created_at) "
                    "VALUES ('leg-lead-1', 'Old', 'User', 'shared@legacy.example', 'Legacy Org', 'NEW', '2026-01-01 00:00:00')"
                )
            )

        migrate_additive_columns(engine)
        inspector = inspect(engine)

        for table_name in (
            "companies",
            "leads",
            "conversations",
            "ai_artifacts",
            "notifications",
            "uploaded_sales_datasets",
        ):
            cols = {c["name"] for c in inspector.get_columns(table_name)}
            self.assertIn("user_id", cols, f"Missing user_id on {table_name}")
            idxs = {i["name"] for i in inspector.get_indexes(table_name)}
            self.assertIn(f"ix_{table_name}_user_id", idxs)

        with Session(engine) as db:
            legacy_lead = db.get(Lead, "leg-lead-1")
            self.assertIsNotNone(legacy_lead)
            assert legacy_lead is not None
            self.assertIsNone(legacy_lead.user_id)
            self.assertIsNotNone(legacy_lead.company_id)
            legacy_company = db.get(Company, legacy_lead.company_id)
            self.assertIsNotNone(legacy_company)
            assert legacy_company is not None
            self.assertIsNone(legacy_company.user_id)

            # New users can still use the exact same company_name & email after migration
            db.add_all(
                [
                    Company(id="c-u1", user_id="u1", company_name="Legacy Org"),
                    Company(id="c-u2", user_id="u2", company_name="Legacy Org"),
                    Lead(
                        id="l-u1",
                        user_id="u1",
                        first_name="A",
                        last_name="One",
                        email="shared@legacy.example",
                        company_name="Legacy Org",
                        company_id="c-u1",
                        status="NEW",
                    ),
                    Lead(
                        id="l-u2",
                        user_id="u2",
                        first_name="B",
                        last_name="Two",
                        email="shared@legacy.example",
                        company_name="Legacy Org",
                        company_id="c-u2",
                        status="NEW",
                    ),
                ]
            )
            db.commit()

        engine.dispose()


if __name__ == "__main__":
    unittest.main()
