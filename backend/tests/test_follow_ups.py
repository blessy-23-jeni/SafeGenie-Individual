import json
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.security import hash_password
from app.database.connection import Base, get_db
from app.database.migrations import migrate_additive_columns
from app.models.company import Company
from app.models.follow_up import FollowUp
from app.models.lead import Lead
from app.models.notification import Notification
from app.models.user import User
from app.routers.agent import router as agent_router
from app.routers.auth import router as auth_router
from app.routers.follow_ups import router as follow_ups_router
from app.routers.leads import router as leads_router
from app.routers.notifications import router as notifications_router
from app.schemas.agent import AgentChatGeminiOutput, AgentProposedAction


class FollowUpSchedulerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)

        self.app = FastAPI()
        self.app.include_router(auth_router)
        self.app.include_router(leads_router)
        self.app.include_router(follow_ups_router)
        self.app.include_router(notifications_router)
        self.app.include_router(agent_router)

        def override_get_db():
            with Session(self.engine) as db:
                yield db

        self.app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(self.app)

    def tearDown(self) -> None:
        self.client.close()
        self.engine.dispose()

    def _register_and_create_lead(
        self,
        *,
        email: str,
        full_name: str = "User One",
        lead_email: str = "prospect@example.com",
        status: str = "NEW",
        deal_value: float | None = 25000.0,
    ) -> tuple[dict[str, str], str, str]:
        with patch.dict(
            "os.environ",
            {"JWT_SECRET_KEY": "followup-test-secret-key-0123456789"},
        ):
            reg = self.client.post(
                "/api/auth/register",
                json={
                    "full_name": full_name,
                    "email": email,
                    "password": "Password123!",
                    "confirm_password": "Password123!",
                },
            )
            self.assertEqual(reg.status_code, 201, reg.text)
            token = reg.json()["access_token"]
            user_id = reg.json()["user"]["id"]
            headers = {"Authorization": f"Bearer {token}"}

            with patch("app.routers.leads.sync_created_lead_to_hubspot") as mock_sync:
                mock_sync.return_value = {
                    "hubspot_synced": False,
                    "hubspot_sync_status": "skipped",
                    "hubspot_sync_error": None,
                }
                lead_resp = self.client.post(
                    "/api/leads/",
                    headers=headers,
                    json={
                        "first_name": "Jordan",
                        "last_name": "Lee",
                        "email": lead_email,
                        "company_name": "Acme Robotics",
                        "job_title": "VP Sales",
                        "status": status,
                        "deal_value": deal_value,
                    },
                )
            self.assertEqual(lead_resp.status_code, 201, lead_resp.text)
            return headers, user_id, lead_resp.json()["id"]

    def test_additive_migration_creates_follow_ups_table_and_preserves_existing_records(
        self,
    ) -> None:
        legacy_engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        with legacy_engine.begin() as conn:
            conn.execute(
                text(
                    "CREATE TABLE users (id VARCHAR(36) PRIMARY KEY, full_name VARCHAR(120) NOT NULL, "
                    "email VARCHAR(255) NOT NULL UNIQUE, password_hash VARCHAR(255) NOT NULL, "
                    "is_active BOOLEAN NOT NULL, created_at DATETIME NOT NULL)"
                )
            )
            conn.execute(
                text(
                    "CREATE TABLE companies (id VARCHAR(36) PRIMARY KEY, user_id VARCHAR(36), "
                    "company_name VARCHAR(255) NOT NULL, industry VARCHAR(120), website VARCHAR(255), "
                    "company_size VARCHAR(80), location VARCHAR(120), description TEXT, "
                    "business_needs TEXT, created_at DATETIME NOT NULL)"
                )
            )
            conn.execute(
                text(
                    "CREATE TABLE leads (id VARCHAR(36) PRIMARY KEY, user_id VARCHAR(36), "
                    "first_name VARCHAR(100) NOT NULL, last_name VARCHAR(100) NOT NULL, "
                    "email VARCHAR(255) NOT NULL, company_name VARCHAR(255) NOT NULL, "
                    "company_id VARCHAR(36), job_title VARCHAR(150), status VARCHAR(30) NOT NULL, "
                    "notes TEXT, created_at DATETIME NOT NULL)"
                )
            )
            conn.execute(
                text(
                    "INSERT INTO leads (id, user_id, first_name, last_name, email, company_name, status, created_at) "
                    "VALUES ('legacy-lead-1', NULL, 'Legacy', 'Lead', 'legacy@example.com', 'Legacy Co', 'NEW', '2026-01-01 00:00:00')"
                )
            )

        migrate_additive_columns(legacy_engine)
        insp = inspect(legacy_engine)
        self.assertIn("follow_ups", insp.get_table_names())
        with Session(legacy_engine) as db:
            legacy_lead = db.get(Lead, "legacy-lead-1")
            self.assertIsNotNone(legacy_lead)
            assert legacy_lead is not None
            self.assertIsNone(legacy_lead.user_id)
        legacy_engine.dispose()

    def test_schedule_reschedule_complete_cancel_and_overdue_lifecycle(self) -> None:
        with patch.dict(
            "os.environ",
            {"JWT_SECRET_KEY": "followup-test-secret-key-0123456789"},
        ):
            headers, _, lead_id = self._register_and_create_lead(
                email="owner.a@example.com",
                status="QUALIFIED",
            )

            now_utc = datetime.now(timezone.utc)
            future_time = (now_utc + timedelta(days=2)).isoformat()
            past_time = (now_utc - timedelta(hours=3)).isoformat()

            # Create upcoming follow-up
            c1 = self.client.post(
                "/api/follow-ups/",
                headers=headers,
                json={
                    "lead_id": lead_id,
                    "title": "Pricing walkthrough",
                    "channel": "CALL",
                    "priority": "HIGH",
                    "scheduled_at": future_time,
                    "notes": "Confirm seats count",
                },
            )
            self.assertEqual(c1.status_code, 201, c1.text)
            f1 = c1.json()
            self.assertEqual(f1["status"], "PENDING")
            self.assertFalse(f1["is_overdue"])

            # Create overdue follow-up
            c2 = self.client.post(
                "/api/follow-ups/",
                headers=headers,
                json={
                    "lead_id": lead_id,
                    "title": "Overdue intro touchpoint",
                    "channel": "EMAIL",
                    "priority": "MEDIUM",
                    "scheduled_at": past_time,
                },
            )
            self.assertEqual(c2.status_code, 201, c2.text)
            f2 = c2.json()
            self.assertTrue(f2["is_overdue"])

            # List & filter
            list_all = self.client.get("/api/follow-ups/", headers=headers)
            self.assertEqual(list_all.status_code, 200)
            summary = list_all.json()["summary"]
            self.assertEqual(summary["total_count"], 2)
            self.assertEqual(summary["pending_count"], 2)
            self.assertEqual(summary["overdue_count"], 1)

            overdue_only = self.client.get(
                "/api/follow-ups/?state=overdue", headers=headers
            )
            self.assertEqual(len(overdue_only.json()["items"]), 1)
            self.assertEqual(overdue_only.json()["items"][0]["id"], f2["id"])

            # Lead history
            history = self.client.get(
                f"/api/follow-ups/lead/{lead_id}", headers=headers
            )
            self.assertEqual(history.status_code, 200)
            self.assertEqual(len(history.json()["items"]), 2)

            # Complete overdue follow-up
            done = self.client.patch(
                f"/api/follow-ups/{f2['id']}",
                headers=headers,
                json={"status": "COMPLETED", "completion_notes": "Spoke to VP."},
            )
            self.assertEqual(done.status_code, 200, done.text)
            self.assertEqual(done.json()["status"], "COMPLETED")
            self.assertIsNotNone(done.json()["completed_at"])
            self.assertFalse(done.json()["is_overdue"])

            # Cancel first follow-up then delete it
            cancel = self.client.patch(
                f"/api/follow-ups/{f1['id']}",
                headers=headers,
                json={"status": "CANCELLED"},
            )
            self.assertEqual(cancel.status_code, 200)
            self.assertEqual(cancel.json()["status"], "CANCELLED")

            deleted = self.client.delete(
                f"/api/follow-ups/{f1['id']}", headers=headers
            )
            self.assertEqual(deleted.status_code, 200)

    def test_multi_tenant_isolation_blocks_cross_user_access(self) -> None:
        with patch.dict(
            "os.environ",
            {"JWT_SECRET_KEY": "followup-test-secret-key-0123456789"},
        ):
            headers_a, _, lead_a = self._register_and_create_lead(
                email="tenant.a@example.com",
                full_name="Tenant A",
                lead_email="lead.a@example.com",
            )
            headers_b, _, _ = self._register_and_create_lead(
                email="tenant.b@example.com",
                full_name="Tenant B",
                lead_email="lead.b@example.com",
            )

            created = self.client.post(
                "/api/follow-ups/",
                headers=headers_a,
                json={
                    "lead_id": lead_a,
                    "title": "Tenant A private call",
                    "channel": "CALL",
                    "priority": "HIGH",
                    "scheduled_at": (datetime.now(timezone.utc) + timedelta(hours=4)).isoformat(),
                },
            )
            self.assertEqual(created.status_code, 201)
            followup_id = created.json()["id"]

            # User B cannot see, schedule on, update, suggest, or delete User A's records
            list_b = self.client.get("/api/follow-ups/", headers=headers_b)
            self.assertEqual(list_b.status_code, 200)
            self.assertEqual(list_b.json()["items"], [])

            self.assertEqual(
                self.client.post(
                    "/api/follow-ups/",
                    headers=headers_b,
                    json={
                        "lead_id": lead_a,
                        "title": "Hijack attempt",
                        "channel": "CALL",
                        "priority": "HIGH",
                        "scheduled_at": datetime.now(timezone.utc).isoformat(),
                    },
                ).status_code,
                404,
            )
            self.assertEqual(
                self.client.get(
                    f"/api/follow-ups/suggestions/{lead_a}", headers=headers_b
                ).status_code,
                404,
            )
            self.assertEqual(
                self.client.get(
                    f"/api/follow-ups/lead/{lead_a}", headers=headers_b
                ).status_code,
                404,
            )
            self.assertEqual(
                self.client.patch(
                    f"/api/follow-ups/{followup_id}",
                    headers=headers_b,
                    json={"status": "COMPLETED"},
                ).status_code,
                404,
            )
            self.assertEqual(
                self.client.delete(
                    f"/api/follow-ups/{followup_id}", headers=headers_b
                ).status_code,
                404,
            )

    def test_due_and_overdue_reminder_notifications_are_idempotent(self) -> None:
        with patch.dict(
            "os.environ",
            {"JWT_SECRET_KEY": "followup-test-secret-key-0123456789"},
        ):
            headers_a, _, lead_a = self._register_and_create_lead(
                email="notify.a@example.com",
                lead_email="due.lead@example.com",
            )
            headers_b, _, _ = self._register_and_create_lead(
                email="notify.b@example.com",
                lead_email="other.lead@example.com",
            )

            due_soon = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
            created = self.client.post(
                "/api/follow-ups/",
                headers=headers_a,
                json={
                    "lead_id": lead_a,
                    "title": "Send proposal deck",
                    "channel": "EMAIL",
                    "priority": "HIGH",
                    "scheduled_at": due_soon,
                },
            )
            self.assertEqual(created.status_code, 201)
            fid = created.json()["id"]

            # First notifications poll emits FOLLOWUP_DUE once
            n1 = self.client.get("/api/notifications/", headers=headers_a)
            self.assertEqual(n1.status_code, 200)
            events1 = [n["event_type"] for n in n1.json()["notifications"]]
            self.assertEqual(events1.count("FOLLOWUP_DUE"), 1)
            self.assertEqual(events1.count("FOLLOWUP_SCHEDULED"), 1)

            # Second poll does not duplicate reminder
            n2 = self.client.get("/api/notifications/", headers=headers_a)
            events2 = [n["event_type"] for n in n2.json()["notifications"]]
            self.assertEqual(events2.count("FOLLOWUP_DUE"), 1)

            # User B does not receive User A's reminder
            nb = self.client.get("/api/notifications/", headers=headers_b)
            events_b = [n["event_type"] for n in nb.json()["notifications"]]
            self.assertNotIn("FOLLOWUP_DUE", events_b)

            # Rescheduling to future resets reminder_notified_at
            rescheduled = self.client.patch(
                f"/api/follow-ups/{fid}",
                headers=headers_a,
                json={
                    "scheduled_at": (
                        datetime.now(timezone.utc) + timedelta(days=3)
                    ).isoformat()
                },
            )
            self.assertEqual(rescheduled.status_code, 200)
            self.assertIsNone(rescheduled.json()["reminder_notified_at"])

    def test_rule_based_suggestions_vary_by_status_and_avoid_pending_collisions(
        self,
    ) -> None:
        with patch.dict(
            "os.environ",
            {"JWT_SECRET_KEY": "followup-test-secret-key-0123456789"},
        ):
            headers, _, lead_neg = self._register_and_create_lead(
                email="suggest@example.com",
                status="NEGOTIATION",
                lead_email="neg@example.com",
            )
            first_sug = self.client.get(
                f"/api/follow-ups/suggestions/{lead_neg}", headers=headers
            )
            self.assertEqual(first_sug.status_code, 200, first_sug.text)
            self.assertEqual(first_sug.json()["suggested_channel"], "CALL")
            self.assertEqual(first_sug.json()["suggested_priority"], "HIGH")
            first_dt = datetime.fromisoformat(first_sug.json()["suggested_at"])

            # Schedule at suggested time -> next suggestion shifts away from collision date
            self.client.post(
                "/api/follow-ups/",
                headers=headers,
                json={
                    "lead_id": lead_neg,
                    "title": first_sug.json()["suggested_title"],
                    "channel": first_sug.json()["suggested_channel"],
                    "priority": first_sug.json()["suggested_priority"],
                    "scheduled_at": first_sug.json()["suggested_at"],
                },
            )
            second_sug = self.client.get(
                f"/api/follow-ups/suggestions/{lead_neg}", headers=headers
            )
            self.assertEqual(second_sug.status_code, 200)
            second_dt = datetime.fromisoformat(second_sug.json()["suggested_at"])
            self.assertGreater(second_dt.date(), first_dt.date())

    def test_coactive_ai_schedule_followup_confirmation_gate_and_isolation(
        self,
    ) -> None:
        with patch.dict(
            "os.environ",
            {"JWT_SECRET_KEY": "followup-test-secret-key-0123456789"},
        ):
            headers_a, _, lead_a = self._register_and_create_lead(
                email="ai.a@example.com",
                status="PROPOSAL",
                lead_email="ai.lead.a@example.com",
            )
            headers_b, _, _ = self._register_and_create_lead(
                email="ai.b@example.com",
                status="NEW",
                lead_email="ai.lead.b@example.com",
            )

            # 1. Proactive brief proposes SCHEDULE_FOLLOW_UP but writes nothing until confirmed
            brief = self.client.get("/api/ai/agent/proactive-brief", headers=headers_a)
            self.assertEqual(brief.status_code, 200, brief.text)
            proposed = [
                act
                for act in brief.json()["proposed_actions"]
                if act["action_type"] == "SCHEDULE_FOLLOW_UP"
            ]
            self.assertTrue(len(proposed) >= 1)
            self.assertTrue(proposed[0]["requires_confirmation"])
            self.assertEqual(
                len(self.client.get("/api/follow-ups/", headers=headers_a).json()["items"]),
                0,
            )

            # 2. Chat proposal is sanitized cleanly for owned lead & unconfirmed in DB
            mocked_chat = AgentChatGeminiOutput(
                reply="I recommend scheduling a proposal follow-up call.",
                factual_highlights=["Lead is in PROPOSAL status."],
                recommended_next_steps=["Confirm follow-up timing."],
                suggested_questions=["Open Follow-ups calendar?"],
                proposed_actions=[
                    AgentProposedAction(
                        action_id="act-1",
                        action_type="SCHEDULE_FOLLOW_UP",
                        title="Schedule proposal review",
                        description="Schedule a call tomorrow morning.",
                        lead_id=lead_a,
                        followup_title="Proposal decision call",
                        followup_channel="CALL",
                        priority="HIGH",
                        followup_scheduled_at=datetime.now(timezone.utc) + timedelta(days=1),
                    )
                ],
            )
            with patch(
                "app.services.coactive_agent.generate_structured_response",
                return_value=mocked_chat,
            ):
                chat_resp = self.client.post(
                    "/api/ai/agent/chat",
                    headers=headers_a,
                    json={"message": "What follow-up should I schedule?"},
                )
            self.assertEqual(chat_resp.status_code, 200, chat_resp.text)
            self.assertEqual(len(chat_resp.json()["proposed_actions"]), 1)
            self.assertEqual(
                len(self.client.get("/api/follow-ups/", headers=headers_a).json()["items"]),
                0,
            )

            # 3. Cross-user confirmation attempt fails with 404
            act = chat_resp.json()["proposed_actions"][0]
            cross_confirm = self.client.post(
                "/api/ai/agent/confirm-action",
                headers=headers_b,
                json={
                    "action_type": "SCHEDULE_FOLLOW_UP",
                    "lead_id": lead_a,
                    "followup_title": act["followup_title"],
                    "followup_channel": act["followup_channel"],
                    "followup_scheduled_at": act["followup_scheduled_at"],
                    "priority": act["priority"],
                },
            )
            self.assertEqual(cross_confirm.status_code, 404)

            # 4. Owner confirmation persists FollowUp with source='coactive_agent'
            confirm_resp = self.client.post(
                "/api/ai/agent/confirm-action",
                headers=headers_a,
                json={
                    "action_type": "SCHEDULE_FOLLOW_UP",
                    "lead_id": lead_a,
                    "followup_title": act["followup_title"],
                    "followup_channel": act["followup_channel"],
                    "followup_scheduled_at": act["followup_scheduled_at"],
                    "priority": act["priority"],
                },
            )
            self.assertEqual(confirm_resp.status_code, 200, confirm_resp.text)
            self.assertTrue(confirm_resp.json()["executed"])
            self.assertIsNotNone(confirm_resp.json()["created_followup_id"])

            items = self.client.get("/api/follow-ups/", headers=headers_a).json()["items"]
            self.assertEqual(len(items), 1)
            self.assertEqual(items[0]["source"], "coactive_agent")
            self.assertEqual(items[0]["title"], "Proposal decision call")


if __name__ == "__main__":
    unittest.main()
