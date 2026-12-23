import json
import os
import unittest
from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.database.connection import Base, get_db
from app.models.ai_artifact import AIArtifact
from app.models.company import Company
from app.models.conversation import ActionItem, Conversation
from app.models.lead import Lead
from app.models.sales_dataset import UploadedSalesDataset
from app.routers.agent import router as agent_router
from app.routers.auth import router as auth_router
from app.routers.companies import router as companies_router
from app.routers.conversations import router as conversations_router
from app.routers.dashboard import router as dashboard_router
from app.routers.leads import router as leads_router
from app.routers.sales import router as sales_router
from app.schemas.agent import AgentChatGeminiOutput, AgentProposedAction
from app.schemas.ai import EmailDraftContent
from app.services.gemini import GeminiConfigurationError, GeminiGenerationError


class CoactiveAgentTests(unittest.TestCase):
    def setUp(self) -> None:
        env_patcher = patch.dict(
            os.environ,
            {
                "JWT_SECRET_KEY": "coactive-agent-test-secret-key-0123456789",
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
            conversations_router,
            sales_router,
            agent_router,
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

    def _register_user(self, full_name: str, email: str) -> dict[str, object]:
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
            "id": body["user"]["id"],
            "headers": {"Authorization": f"Bearer {body['access_token']}"},
        }

    def _seed_user_workspace(self, user_id: str, prefix: str) -> dict[str, str]:
        now = datetime.now(timezone.utc)
        with Session(self.engine) as db:
            company = Company(
                user_id=user_id,
                company_name=f"{prefix} Enterprise Cloud",
                industry="Enterprise SaaS",
                website=f"https://{prefix.lower()}.example",
                employee_count=450,
                technologies="Python, React, PostgreSQL",
                business_needs="Automated revenue forecasting and lead prioritization",
                status="Active",
            )
            db.add(company)
            db.flush()

            hot_lead = Lead(
                user_id=user_id,
                first_name=f"{prefix}Maya",
                last_name="Director",
                email=f"maya.{prefix.lower()}@enterprise.example",
                phone="+1-555-0199",
                company_name=company.company_name,
                company_id=company.id,
                job_title="VP of Revenue Operations",
                status="NEW",
                deal_value=75000.0,
                created_at=(now - timedelta(days=10)).replace(tzinfo=None),
            )
            db.add(hot_lead)
            db.flush()

            conv = Conversation(
                user_id=user_id,
                lead_id=hot_lead.id,
                company_id=company.id,
                title=f"{prefix} Discovery Call",
                source_type="manual",
                transcript_text="Discussed onboarding SLA and pricing.",
                meeting_date=now - timedelta(days=8),
            )
            db.add(conv)
            db.flush()

            overdue_item = ActionItem(
                conversation_id=conv.id,
                lead_id=hot_lead.id,
                description=f"{prefix} Send security whitepaper",
                owner=f"{prefix} Rep",
                priority="HIGH",
                due_date=date.today() - timedelta(days=2),
                status="OPEN",
            )
            db.add(overdue_item)

            dataset = UploadedSalesDataset(
                user_id=user_id,
                filename=f"{prefix.lower()}_sales.csv",
                columns=["Transaction_ID", "Sale_Date", "Product_Name", "Revenue", "Units_Sold"],
                rows=[
                    {
                        "Transaction_ID": f"{prefix}-1",
                        "Sale_Date": "2026-10-05",
                        "Product_Name": f"{prefix} Core Suite",
                        "Revenue": "12000",
                        "Units_Sold": "4",
                    },
                    {
                        "Transaction_ID": f"{prefix}-2",
                        "Sale_Date": "2026-11-05",
                        "Product_Name": f"{prefix} Core Suite",
                        "Revenue": "18000",
                        "Units_Sold": "6",
                    },
                ],
            )
            db.add(dataset)
            db.commit()
            return {
                "company_id": company.id,
                "lead_id": hot_lead.id,
                "conversation_id": conv.id,
                "action_item_id": overdue_item.id,
            }

    def test_proactive_brief_and_chat_are_strictly_isolated_per_user(self) -> None:
        user_a = self._register_user("Alice Agent", "alice.agent@example.com")
        user_b = self._register_user("Bob Agent", "bob.agent@example.com")
        seed_a = self._seed_user_workspace(str(user_a["id"]), "Alpha")

        # User A brief surfaces Alpha's overdue action item, hot lead, pipeline, and dataset
        brief_a = self.client.get(
            "/api/ai/agent/proactive-brief",
            headers=user_a["headers"],  # type: ignore[arg-type]
        )
        self.assertEqual(brief_a.status_code, 200, brief_a.text)
        brief_a_body = brief_a.json()
        self.assertTrue(brief_a_body["has_crm_data"])
        self.assertTrue(brief_a_body["has_sales_dataset"])
        categories_a = {item["category"] for item in brief_a_body["insights"]}
        self.assertIn("overdue_action", categories_a)
        self.assertIn("lead_attention", categories_a)
        self.assertIn("sales_performance", categories_a)
        source_labels = {item["source_label"] for item in brief_a_body["insights"]}
        self.assertIn("Live CRM Data", source_labels)
        self.assertIn("Sales Dataset", source_labels)
        self.assertGreaterEqual(len(brief_a_body["proposed_actions"]), 1)

        # User B brief sees empty workspace and zero leakage from User A
        brief_b = self.client.get(
            "/api/ai/agent/proactive-brief",
            headers=user_b["headers"],  # type: ignore[arg-type]
        )
        self.assertEqual(brief_b.status_code, 200, brief_b.text)
        brief_b_body = brief_b.json()
        self.assertFalse(brief_b_body["has_crm_data"])
        self.assertFalse(brief_b_body["has_sales_dataset"])
        self.assertEqual(brief_b_body["insights"], [])
        self.assertEqual(brief_b_body["proposed_actions"], [])

        # User B querying User A's company_id returns 404
        forbidden_brief = self.client.get(
            f"/api/ai/agent/proactive-brief?selected_company_id={seed_a['company_id']}",
            headers=user_b["headers"],  # type: ignore[arg-type]
        )
        self.assertEqual(forbidden_brief.status_code, 404)

    def test_chat_passes_only_user_context_and_filters_unowned_action_ids(self) -> None:
        user_a = self._register_user("Alice Chat", "alice.chat@example.com")
        user_b = self._register_user("Bob Chat", "bob.chat@example.com")
        seed_a = self._seed_user_workspace(str(user_a["id"]), "Alpha")
        seed_b = self._seed_user_workspace(str(user_b["id"]), "Beta")

        captured_prompts: list[str] = []

        def fake_gemini(prompt: str, response_model):
            captured_prompts.append(prompt)
            # Simulate Gemini returning one valid User A action AND one cross-tenant User B ID
            return AgentChatGeminiOutput(
                reply="Follow up with AlphaMaya Director first (score >= 70) and clear your overdue task.",
                factual_highlights=[
                    "AlphaMaya Director at Alpha Enterprise Cloud is in NEW status with $75,000 deal value.",
                    "1 overdue action item: Alpha Send security whitepaper.",
                ],
                recommended_next_steps=[
                    "Advance AlphaMaya Director to CONTACTED and send the whitepaper today."
                ],
                suggested_questions=["Draft an outreach email for AlphaMaya Director."],
                proposed_actions=[
                    AgentProposedAction(
                        action_id="act-valid-a",
                        action_type="UPDATE_LEAD_STATUS",
                        title="Advance AlphaMaya Director to CONTACTED",
                        description="Move AlphaMaya Director to CONTACTED status.",
                        lead_id=seed_a["lead_id"],
                        new_status="CONTACTED",
                    ),
                    AgentProposedAction(
                        action_id="act-cross-tenant-b",
                        action_type="UPDATE_LEAD_STATUS",
                        title="Tamper Beta lead",
                        description="Should be stripped by backend sanitizer.",
                        lead_id=seed_b["lead_id"],
                        new_status="CONVERTED",
                    ),
                    AgentProposedAction(
                        action_id="act-fake-item",
                        action_type="COMPLETE_ACTION_ITEM",
                        title="Complete Beta item",
                        description="Should be stripped by backend sanitizer.",
                        action_item_id=seed_b["action_item_id"],
                    ),
                ],
            )

        with patch(
            "app.services.coactive_agent.generate_structured_response",
            side_effect=fake_gemini,
        ):
            chat_resp = self.client.post(
                "/api/ai/agent/chat",
                headers=user_a["headers"],  # type: ignore[arg-type]
                json={
                    "message": "Which leads should I follow up with?",
                    "history": [],
                    "active_page": "dashboard",
                },
            )

        self.assertEqual(chat_resp.status_code, 200, chat_resp.text)
        body = chat_resp.json()
        self.assertIn("AlphaMaya Director", body["reply"])
        self.assertEqual(len(body["factual_highlights"]), 2)
        self.assertEqual(len(body["recommended_next_steps"]), 1)
        # Cross-tenant actions were stripped; only User A's action remains
        self.assertEqual(
            [action["action_id"] for action in body["proposed_actions"]],
            ["act-valid-a"],
        )
        self.assertTrue(body["proposed_actions"][0]["requires_confirmation"])

        # Prompt sent to Gemini contained Alpha records and zero Beta records
        self.assertEqual(len(captured_prompts), 1)
        self.assertIn("Alpha Enterprise Cloud", captured_prompts[0])
        self.assertNotIn("Beta Enterprise Cloud", captured_prompts[0])

        # Chat itself NEVER mutated User A's lead status
        lead_after_chat = self.client.get(
            f"/api/leads/{seed_a['lead_id']}",
            headers=user_a["headers"],  # type: ignore[arg-type]
        ).json()
        self.assertEqual(lead_after_chat["status"], "NEW")

        # Cross-user selected_company_id on chat returns 404 without calling Gemini
        cross_chat = self.client.post(
            "/api/ai/agent/chat",
            headers=user_b["headers"],  # type: ignore[arg-type]
            json={
                "message": "Summarize this company.",
                "selected_company_id": seed_a["company_id"],
            },
        )
        self.assertEqual(cross_chat.status_code, 404)

    def test_confirmation_gated_actions_and_cross_user_protection(self) -> None:
        user_a = self._register_user("Alice Confirm", "alice.confirm@example.com")
        user_b = self._register_user("Bob Confirm", "bob.confirm@example.com")
        seed_a = self._seed_user_workspace(str(user_a["id"]), "Gamma")

        # 1. Cross-user confirmation attempts all fail with 404 and leave DB unchanged
        self.assertEqual(
            self.client.post(
                "/api/ai/agent/confirm-action",
                headers=user_b["headers"],  # type: ignore[arg-type]
                json={
                    "action_type": "UPDATE_LEAD_STATUS",
                    "lead_id": seed_a["lead_id"],
                    "new_status": "CONVERTED",
                },
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(
                "/api/ai/agent/confirm-action",
                headers=user_b["headers"],  # type: ignore[arg-type]
                json={
                    "action_type": "COMPLETE_ACTION_ITEM",
                    "action_item_id": seed_a["action_item_id"],
                },
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(
                "/api/ai/agent/confirm-action",
                headers=user_b["headers"],  # type: ignore[arg-type]
                json={
                    "action_type": "CREATE_ACTION_ITEM",
                    "conversation_id": seed_a["conversation_id"],
                    "action_item_description": "Unauthorized item",
                },
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(
                "/api/ai/agent/confirm-action",
                headers=user_b["headers"],  # type: ignore[arg-type]
                json={
                    "action_type": "DRAFT_OUTREACH_EMAIL",
                    "lead_id": seed_a["lead_id"],
                    "email_purpose": "Unauthorized draft",
                },
            ).status_code,
            404,
        )

        # Verify DB remained intact after cross-user attempts
        self.assertEqual(
            self.client.get(
                f"/api/leads/{seed_a['lead_id']}",
                headers=user_a["headers"],  # type: ignore[arg-type]
            ).json()["status"],
            "NEW",
        )

        # 2. User A explicitly confirms UPDATE_LEAD_STATUS
        upd_resp = self.client.post(
            "/api/ai/agent/confirm-action",
            headers=user_a["headers"],  # type: ignore[arg-type]
            json={
                "action_type": "UPDATE_LEAD_STATUS",
                "lead_id": seed_a["lead_id"],
                "new_status": "QUALIFIED",
            },
        )
        self.assertEqual(upd_resp.status_code, 200, upd_resp.text)
        self.assertTrue(upd_resp.json()["executed"])
        lead_updated = self.client.get(
            f"/api/leads/{seed_a['lead_id']}",
            headers=user_a["headers"],  # type: ignore[arg-type]
        ).json()
        self.assertEqual(lead_updated["status"], "QUALIFIED")
        self.assertIsNotNone(lead_updated["first_response_at"])

        # 3. User A explicitly confirms COMPLETE_ACTION_ITEM
        comp_resp = self.client.post(
            "/api/ai/agent/confirm-action",
            headers=user_a["headers"],  # type: ignore[arg-type]
            json={
                "action_type": "COMPLETE_ACTION_ITEM",
                "action_item_id": seed_a["action_item_id"],
            },
        )
        self.assertEqual(comp_resp.status_code, 200, comp_resp.text)
        self.assertEqual(comp_resp.json()["updated_action_item_id"], seed_a["action_item_id"])

        # 4. User A explicitly confirms CREATE_ACTION_ITEM
        create_item_resp = self.client.post(
            "/api/ai/agent/confirm-action",
            headers=user_a["headers"],  # type: ignore[arg-type]
            json={
                "action_type": "CREATE_ACTION_ITEM",
                "lead_id": seed_a["lead_id"],
                "conversation_id": seed_a["conversation_id"],
                "action_item_description": "Schedule pricing walkthrough",
                "priority": "HIGH",
            },
        )
        self.assertEqual(create_item_resp.status_code, 200, create_item_resp.text)
        created_item_id = create_item_resp.json()["created_action_item_id"]
        self.assertIsNotNone(created_item_id)

        # 5. User A explicitly confirms DRAFT_OUTREACH_EMAIL
        with patch(
            "app.services.coactive_agent.generate_structured_response",
            return_value=EmailDraftContent(
                subject="Pricing walkthrough for Gamma Enterprise Cloud",
                body="Hi GammaMaya, happy to walk through our automated forecasting tiers.",
                call_to_action="Does Thursday at 2pm work?",
                follow_up_message="Checking back on Thursday options.",
            ),
        ):
            draft_resp = self.client.post(
                "/api/ai/agent/confirm-action",
                headers=user_a["headers"],  # type: ignore[arg-type]
                json={
                    "action_type": "DRAFT_OUTREACH_EMAIL",
                    "lead_id": seed_a["lead_id"],
                    "email_purpose": "Schedule pricing walkthrough",
                },
            )
        self.assertEqual(draft_resp.status_code, 200, draft_resp.text)
        draft_id = draft_resp.json()["created_draft_id"]
        self.assertIsNotNone(draft_id)
        with Session(self.engine) as db:
            artifact = db.get(AIArtifact, draft_id)
            self.assertIsNotNone(artifact)
            assert artifact is not None
            self.assertEqual(artifact.user_id, user_a["id"])
            self.assertEqual(artifact.artifact_type, "EMAIL_DRAFT")

        # 6. User A explicitly confirms NAVIGATE_MODULE
        nav_resp = self.client.post(
            "/api/ai/agent/confirm-action",
            headers=user_a["headers"],  # type: ignore[arg-type]
            json={
                "action_type": "NAVIGATE_MODULE",
                "target_page": "outreach",
            },
        )
        self.assertEqual(nav_resp.status_code, 200, nav_resp.text)
        self.assertEqual(nav_resp.json()["target_page"], "outreach")

    def test_invalid_requests_and_gemini_error_handling(self) -> None:
        user_a = self._register_user("Alice Errors", "alice.err@example.com")

        # Blank chat message rejected (422)
        blank_resp = self.client.post(
            "/api/ai/agent/chat",
            headers=user_a["headers"],  # type: ignore[arg-type]
            json={"message": "   "},
        )
        self.assertEqual(blank_resp.status_code, 422)

        # Missing required confirmation payload fields rejected (400)
        bad_confirm = self.client.post(
            "/api/ai/agent/confirm-action",
            headers=user_a["headers"],  # type: ignore[arg-type]
            json={"action_type": "UPDATE_LEAD_STATUS"},
        )
        self.assertEqual(bad_confirm.status_code, 400)

        # Gemini configuration error -> 503 sanitized
        with patch(
            "app.services.coactive_agent.generate_structured_response",
            side_effect=GeminiConfigurationError("missing secret"),
        ):
            missing_key = self.client.post(
                "/api/ai/agent/chat",
                headers=user_a["headers"],  # type: ignore[arg-type]
                json={"message": "Summarize my pipeline"},
            )
        self.assertEqual(missing_key.status_code, 503)
        self.assertIn("GEMINI_API_KEY", missing_key.json()["detail"])

        # Gemini generation failure -> 502 sanitized
        with patch(
            "app.services.coactive_agent.generate_structured_response",
            side_effect=GeminiGenerationError("Gemini quota exceeded."),
        ):
            gen_fail = self.client.post(
                "/api/ai/agent/chat",
                headers=user_a["headers"],  # type: ignore[arg-type]
                json={"message": "Summarize my pipeline"},
            )
        self.assertEqual(gen_fail.status_code, 502)
        self.assertIn("Gemini quota exceeded", gen_fail.json()["detail"])


if __name__ == "__main__":
    unittest.main()
