import os
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.security import get_current_user
from app.database.connection import Base, get_db
from app.models.company import Company
from app.models.lead import Lead
from app.models.user import User
from app.routers.ai import router as ai_router
from app.routers.companies import router as companies_router
from app.routers.dashboard import router as dashboard_router
from app.routers.leads import router as leads_router
from app.routers.notifications import router as notifications_router
from app.schemas.ai import (
    CompanyAnalysisContent,
    EmailDraftContent,
    LeadInsightContent,
    OutreachRecommendationContent,
)
from app.services.gemini import GeminiGenerationError


class PlatformApiTests(unittest.TestCase):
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
        self.app.include_router(leads_router)
        self.app.include_router(companies_router)
        self.app.include_router(dashboard_router)
        self.app.include_router(notifications_router)
        self.app.include_router(ai_router)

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

    def create_lead(self, company_name: str = "Northstar Data Works") -> dict:
        response = self.client.post(
            "/api/leads/",
            json={
                "first_name": "Ari",
                "last_name": "Example",
                "email": f"ari{company_name[0].lower()}@example.com",
                "company_name": company_name,
                "job_title": "Operations Manager",
                "status": "NEW",
                "notes": "Synthetic test record.",
            },
        )
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def test_lead_crud_company_linkage_dashboard_and_notifications(self) -> None:
        lead = self.create_lead()
        company_id = lead["company_id"]
        self.assertTrue(company_id)
        companies = self.client.get("/api/companies/").json()
        self.assertEqual(len(companies), 1)
        self.assertEqual(companies[0]["lead_count"], 1)

        dashboard = self.client.get("/api/dashboard/").json()
        self.assertEqual(dashboard["total_companies"], 1)
        self.assertEqual(dashboard["total_leads"], 1)
        self.assertIsNotNone(dashboard["average_lead_score"])

        updated = self.client.patch(
            f"/api/leads/{lead['id']}",
            json={"status": "QUALIFIED"},
        )
        self.assertEqual(updated.status_code, 200, updated.text)
        self.assertEqual(
            self.client.get("/api/dashboard/").json()["qualified_leads"],
            1,
        )
        self.assertEqual(
            self.client.get(f"/api/companies/{company_id}/leads").json()[0]["id"],
            lead["id"],
        )

        self.assertEqual(self.client.delete(f"/api/leads/{lead['id']}").status_code, 200)
        notifications = self.client.get("/api/notifications/").json()
        event_types = {item["event_type"] for item in notifications["notifications"]}
        self.assertTrue({"COMPANY_CREATED", "LEAD_ADDED", "LEAD_UPDATED", "LEAD_DELETED"} <= event_types)
        self.assertGreaterEqual(notifications["unread_count"], 4)
        first_id = notifications["notifications"][0]["id"]
        self.assertTrue(self.client.patch(f"/api/notifications/{first_id}/read").json()["is_read"])
        self.assertGreaterEqual(
            self.client.post("/api/notifications/read-all").json()["updated_count"],
            1,
        )

    def test_lead_dataset_import_creates_profile_and_association(self) -> None:
        csv_content = (
            "first_name,last_name,email,company_name,job_title,industry,company_size,"
            "country,status,notes\n"
            "Ari,Example,ari@example.com,Northstar Data Works,Director,Software,11-50,"
            "Canada,NEW,Synthetic lead\n"
            "Ren,Sample,ren@example.com,Northstar Data Works,Manager,Software,11-50,"
            "Canada,QUALIFIED,Synthetic lead\n"
        )
        preview = self.client.post(
            "/api/leads/bulk-import/preview",
            files={"file": ("leads.csv", csv_content, "text/csv")},
        )
        self.assertEqual(preview.status_code, 200, preview.text)
        self.assertEqual(preview.json()["valid_count"], 2)
        self.assertEqual(preview.json()["company_count"], 1)

        imported = self.client.post(
            "/api/leads/bulk-import",
            files={"file": ("leads.csv", csv_content, "text/csv")},
        )
        self.assertEqual(imported.status_code, 200, imported.text)
        self.assertEqual(imported.json()["successful_count"], 2)
        self.assertEqual(imported.json()["companies_created"], 1)
        company = self.client.get("/api/companies/").json()[0]
        self.assertEqual(company["industry"], "Software")
        self.assertEqual(company["lead_count"], 2)
        self.assertEqual(len(self.client.get(f"/api/companies/{company['id']}/leads").json()), 2)

    def test_company_import_validates_and_updates_profiles_without_deleting(self) -> None:
        csv_content = (
            "company_name,industry,website,company_size,location,description,business_needs\n"
            "Northstar Data Works,Software,https://northstar.example,11-50,Toronto,"
            "Fictional provider,CRM integration\n"
            "Northstar Data Works,Software,https://northstar.example,11-50,Toronto,"
            "Duplicate row,Duplicate row\n"
            "Invalid Co,Technology,not-a-url,1-10,Remote,,\n"
        )
        preview = self.client.post(
            "/api/companies/bulk-import/preview",
            files={"file": ("companies.csv", csv_content, "text/csv")},
        )
        self.assertEqual(preview.status_code, 200, preview.text)
        self.assertEqual(preview.json()["valid_count"], 1)
        self.assertEqual(preview.json()["duplicate_count"], 1)
        self.assertEqual(preview.json()["failed_count"], 1)

        imported = self.client.post(
            "/api/companies/bulk-import",
            files={"file": ("companies.csv", csv_content, "text/csv")},
        )
        self.assertEqual(imported.status_code, 200, imported.text)
        self.assertEqual(imported.json()["successful_count"], 1)
        self.assertEqual(len(self.client.get("/api/companies/").json()), 1)
        company = self.client.get("/api/companies/").json()[0]
        self.assertEqual(company["website"], "https://northstar.example/")

    def test_primary_company_dataset_connects_contact_scoring_and_ai_context(self) -> None:
        csv_content = (
            "company_name,industry,contact_person,email,phone,website,"
            "employee_count,location,description,technologies,status\n"
            "Avenro Analytics,Software,Aven Aldren,"
            "aven.aldren.0001@contacts.example.com,+1-202-555-0100,"
            "https://avenro-001.example,24,Toronto Canada,"
            "Fictional workflow provider,AWS and Salesforce,Prospect\n"
            "Avenro Analytics,Software,Ren Sample,"
            "ren.sample.0002@contacts.example.com,+1-202-555-0101,"
            "https://avenro-002.example,42,Dublin Ireland,"
            "Duplicate company row,Azure and HubSpot,Prospect\n"
            "Invalid Systems,Software,Casey Sample,not-an-email,+1-303-555-0102,"
            "https://invalid-003.example,not-a-number,Austin United States,"
            "Fictional provider,AWS,Prospect\n"
            "\n"
        )
        files = {"file": ("company_dataset.csv", csv_content, "text/csv")}
        preview = self.client.post("/api/companies/bulk-import/preview", files=files)
        self.assertEqual(preview.status_code, 200, preview.text)
        self.assertEqual(
            (
                preview.json()["valid_count"],
                preview.json()["duplicate_count"],
                preview.json()["failed_count"],
                preview.json()["skipped_count"],
            ),
            (1, 1, 1, 2),
        )

        imported = self.client.post("/api/companies/bulk-import", files=files)
        self.assertEqual(imported.status_code, 200, imported.text)
        self.assertEqual(imported.json()["successful_count"], 1)
        self.assertEqual(imported.json()["contacts_created"], 1)
        self.assertEqual(imported.json()["failed_count"], 1)
        self.assertEqual(imported.json()["skipped_count"], 2)

        company = self.client.get("/api/companies/").json()[0]
        self.assertEqual(company["employee_count"], 24)
        self.assertEqual(company["company_size"], "11-50")
        self.assertEqual(company["technologies"], "AWS and Salesforce")
        self.assertEqual(company["lead_count"], 1)
        leads = self.client.get(f"/api/companies/{company['id']}/leads").json()
        self.assertEqual(len(leads), 1)
        lead = leads[0]
        self.assertEqual(lead["email"], "aven.aldren.0001@contacts.example.com")
        self.assertEqual(lead["phone"], "+1-202-555-0100")
        self.assertEqual(lead["company_id"], company["id"])

        score = self.client.post(f"/api/ai/leads/{lead['id']}/score", json={})
        self.assertEqual(score.status_code, 201, score.text)
        company_factor = next(
            factor
            for factor in score.json()["result"]["factors"]
            if factor["name"] == "Company context"
        )
        self.assertEqual(company_factor["score"], 22)

        outputs = [
            CompanyAnalysisContent(
                overview="Synthetic company profile analysis.",
                industry_analysis="Validate general industry observations.",
                potential_business_needs=["Confirm current workflow priorities."],
                possible_customer_challenges=["Validate integration requirements."],
                potential_sales_opportunities=["Explore CRM fit."],
                recommended_next_actions=["Ask about near-term priorities."],
                suggested_sales_approach="Start with a discovery question.",
            ),
            LeadInsightContent(
                summary="Use the actual linked lead and company fields.",
                potential_business_needs=["Confirm current needs."],
                qualification_insights=["Verify decision responsibilities."],
                potential_sales_opportunities=["Explore workflow fit."],
                possible_challenges=["Timing is not provided."],
                suggested_approach="Ask a relevant discovery question.",
                recommended_next_action="Confirm priorities with the contact.",
            ),
            EmailDraftContent(
                subject="Discussing workflow priorities",
                body="Hello Aven, could we discuss your workflow priorities?",
                call_to_action="Would next week work?",
                follow_up_message="Following up on the workflow discussion.",
            ),
        ]
        with patch(
            "app.routers.ai.generate_structured_response",
            side_effect=outputs,
        ) as generate:
            company_analysis = self.client.post(
                f"/api/ai/companies/{company['id']}/analyze"
            )
            lead_insight = self.client.post(
                f"/api/ai/leads/{lead['id']}/insights",
                json={},
            )
            email = self.client.post(
                "/api/ai/outreach/emails",
                json={
                    "lead_id": lead["id"],
                    "company_id": company["id"],
                    "purpose": "Discuss workflow priorities",
                },
            )
        self.assertEqual(company_analysis.status_code, 201, company_analysis.text)
        self.assertEqual(lead_insight.status_code, 201, lead_insight.text)
        self.assertEqual(email.status_code, 201, email.text)
        prompts = [call.args[0] for call in generate.call_args_list]
        self.assertIn("AWS and Salesforce", prompts[0])
        self.assertIn("24", prompts[0])
        self.assertIn("+1-202-555-0100", prompts[1])
        self.assertIn("Software", prompts[2])
        self.assertIn('"first_name": "Aven"', prompts[2])
        self.assertIn('"last_name": "Aldren"', prompts[2])
        self.assertIn("AWS and Salesforce", prompts[2])

    def test_generated_company_dataset_imports_all_companies_and_contacts(self) -> None:
        dataset_path = (
            Path(__file__).resolve().parents[1]
            / "datasets"
            / "company_dataset.csv"
        )
        with dataset_path.open("rb") as dataset_file:
            response = self.client.post(
                "/api/companies/bulk-import",
                files={
                    "file": (
                        dataset_path.name,
                        dataset_file.read(),
                        "text/csv",
                    )
                },
            )

        self.assertEqual(response.status_code, 200, response.text)
        result = response.json()
        self.assertEqual(result["successful_count"], 120)
        self.assertEqual(result["contacts_created"], 120)
        self.assertEqual(result["failed_count"], 0)
        self.assertEqual(result["skipped_count"], 0)
        companies = self.client.get("/api/companies/").json()
        self.assertEqual(len(companies), 120)
        self.assertEqual(sum(company["lead_count"] for company in companies), 120)
        dashboard = self.client.get("/api/dashboard/").json()
        self.assertEqual(dashboard["total_companies"], 120)
        self.assertEqual(dashboard["total_leads"], 120)

    def test_company_import_reports_email_already_owned_by_another_profile(self) -> None:
        company = self.client.post(
            "/api/companies/",
            json={
                "company_name": "Northstar Data Works",
                "email": "shared@contacts.example.com",
            },
        )
        self.assertEqual(company.status_code, 201, company.text)
        csv_content = (
            "company_name,industry,contact_person,email,phone,website,"
            "employee_count,location,description,technologies,status\n"
            "Avenro Analytics,Software,Aven Aldren,shared@contacts.example.com,"
            "+1-202-555-0100,https://avenro.example,24,Toronto,"
            "Fictional provider,AWS,Prospect\n"
        )

        preview = self.client.post(
            "/api/companies/bulk-import/preview",
            files={"file": ("companies.csv", csv_content, "text/csv")},
        )

        self.assertEqual(preview.status_code, 200, preview.text)
        self.assertEqual(preview.json()["valid_count"], 0)
        self.assertEqual(preview.json()["failed_count"], 1)
        self.assertIn(
            "already associated with a different company",
            preview.json()["issues"][0]["reasons"][0],
        )
        self.assertEqual(len(self.client.get("/api/companies/").json()), 1)

    def test_scoring_email_generation_history_and_event_notifications(self) -> None:
        company_response = self.client.post(
            "/api/companies/",
            json={
                "company_name": "Northstar Data Works",
                "industry": "Software",
                "website": "https://northstar.example",
                "business_needs": "CRM integration",
            },
        )
        self.assertEqual(company_response.status_code, 201, company_response.text)
        company = company_response.json()
        lead = self.create_lead()

        score = self.client.post(f"/api/ai/leads/{lead['id']}/score", json={})
        self.assertEqual(score.status_code, 201, score.text)
        self.assertIn(score.json()["result"]["category"], {"Hot", "Warm", "Cold"})

        draft = EmailDraftContent(
            subject="Planning a CRM integration",
            body="Hello Ari, could we discuss your CRM integration needs?",
            call_to_action="Would next week work?",
            follow_up_message="Following up on the CRM integration discussion.",
        )
        with patch(
            "app.routers.ai.generate_structured_response",
            return_value=draft,
        ) as generate:
            response = self.client.post(
                "/api/ai/outreach/emails",
                json={
                    "lead_id": lead["id"],
                    "company_id": company["id"],
                    "purpose": "Discuss CRM integration",
                },
            )
        self.assertEqual(response.status_code, 201, response.text)
        self.assertIn("CRM integration", generate.call_args.args[0])
        history = self.client.get(
            f"/api/ai/outreach/emails?lead_id={lead['id']}"
        )
        self.assertEqual(history.status_code, 200, history.text)
        self.assertEqual(len(history.json()), 1)
        notification_types = {
            item["event_type"]
            for item in self.client.get("/api/notifications/").json()["notifications"]
        }
        self.assertIn("LEAD_SCORING_COMPLETED", notification_types)
        self.assertIn("AI_EMAIL_GENERATED", notification_types)

    def test_company_and_lead_intelligence_use_saved_profiles(self) -> None:
        company_response = self.client.post(
            "/api/companies/",
            json={
                "company_name": "Northstar Data Works",
                "industry": "Software",
                "description": "Fictional provider of workflow software.",
                "business_needs": "CRM integration",
            },
        )
        self.assertEqual(company_response.status_code, 201, company_response.text)
        company = company_response.json()
        lead = self.create_lead()

        outputs = [
            CompanyAnalysisContent(
                overview="A synthetic profile for demonstration.",
                industry_analysis="Industry hypotheses require validation.",
                potential_business_needs=["Validate the stated CRM need."],
                possible_customer_challenges=["Confirm integration constraints."],
                potential_sales_opportunities=["Explore CRM workflow fit."],
                recommended_next_actions=["Ask whether the integration is a current priority."],
                suggested_sales_approach="Ask about the stated integration goal.",
            ),
            LeadInsightContent(
                summary="Use the lead and saved company profile as context.",
                potential_business_needs=["Confirm stated company need."],
                qualification_insights=["Verify decision responsibilities."],
                potential_sales_opportunities=["Explore CRM workflow fit."],
                possible_challenges=["Timing is not provided."],
                suggested_approach="Ask a discovery question.",
                recommended_next_action="Confirm priorities with the lead.",
            ),
            OutreachRecommendationContent(
                recommended_channel="Email",
                suggested_approach="Reference the supplied business need.",
                personalized_message_strategy="Keep the message specific and tentative.",
                recommended_next_action="Ask whether the need is current.",
                engagement_improvement_suggestions=["Use a concise, relevant follow-up."],
            ),
        ]
        with patch(
            "app.routers.ai.generate_structured_response",
            side_effect=outputs,
        ) as generate:
            company_analysis = self.client.post(
                f"/api/ai/companies/{company['id']}/analyze"
            )
            lead_insight = self.client.post(
                f"/api/ai/leads/{lead['id']}/insights",
                json={"additional_context": "No verified engagement yet."},
            )
            outreach_plan = self.client.post(
                f"/api/ai/leads/{lead['id']}/recommendations",
                json={},
            )

        self.assertEqual(company_analysis.status_code, 201, company_analysis.text)
        self.assertEqual(lead_insight.status_code, 201, lead_insight.text)
        self.assertEqual(outreach_plan.status_code, 201, outreach_plan.text)
        prompts = [call.args[0] for call in generate.call_args_list]
        self.assertIn("CRM integration", prompts[0])
        self.assertIn("Northstar Data Works", prompts[1])
        self.assertIn("Synthetic test record.", prompts[1])
        self.assertIn("CRM integration", prompts[1])
        self.assertIn("Software", prompts[2])
        history = self.client.get(f"/api/ai/leads/{lead['id']}/insights")
        self.assertEqual(history.status_code, 200, history.text)
        self.assertEqual(len(history.json()), 1)
        self.assertIn(
            "Explore CRM workflow fit.",
            history.json()[0]["insight"]["potential_sales_opportunities"],
        )

    def test_company_intelligence_returns_safe_configuration_and_api_errors(self) -> None:
        company_response = self.client.post(
            "/api/companies/",
            json={"company_name": "Northstar Data Works", "industry": "Software"},
        )
        self.assertEqual(company_response.status_code, 201, company_response.text)
        company_id = company_response.json()["id"]

        with patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
            missing_key = self.client.post(
                f"/api/ai/companies/{company_id}/analyze"
            )
        self.assertEqual(missing_key.status_code, 503, missing_key.text)
        self.assertIn("GEMINI_API_KEY", missing_key.json()["detail"])

        with patch(
            "app.routers.ai.generate_structured_response",
            side_effect=GeminiGenerationError(
                "Gemini returned data that did not match the required response format."
            ),
        ):
            invalid_response = self.client.post(
                f"/api/ai/companies/{company_id}/analyze"
            )
        self.assertEqual(invalid_response.status_code, 502, invalid_response.text)
        self.assertNotIn("api_key", invalid_response.text.lower())


if __name__ == "__main__":
    unittest.main()
