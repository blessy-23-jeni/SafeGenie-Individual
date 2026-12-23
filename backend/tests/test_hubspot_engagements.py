import os
import unittest
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.security import get_current_user
from app.database.connection import Base, get_db
from app.models.company import Company
from app.models.conversation import Conversation
from app.models.lead import Lead
from app.models.notification import Notification
from app.models.user import User
from app.routers.conversations import router as conversations_router
from app.routers.hubspot import router as hubspot_router


def _mock_response(status_code: int, payload: dict | None = None):
    resp = MagicMock()
    resp.status_code = status_code
    resp.headers = {}
    if payload is None:
        resp.json.side_effect = ValueError("No JSON")
    else:
        resp.json.return_value = payload
    return resp


class HubSpotEngagementsTests(unittest.TestCase):
    def setUp(self) -> None:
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
        self.app.include_router(hubspot_router)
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

    def test_pull_engagements_imports_paginates_links_and_preserves_unlinked(self) -> None:
        with Session(self.engine) as db:
            company = Company(
                user_id="test-user",
                company_name="HubSpot",
                hubspot_id="hs-comp-1",
            )
            db.add(company)
            db.flush()
            lead = Lead(
                user_id="test-user",
                first_name="Maria",
                last_name="Johnson",
                email="maria@hubspot.com",
                company_name="HubSpot",
                company_id=company.id,
                hubspot_id="hs-ct-1",
                status="NEW",
            )
            db.add(lead)
            db.commit()

        mock_session = MagicMock()
        mock_session.__enter__.return_value = mock_session
        mock_session.get.side_effect = [
            # Meetings page 1 (cursor pagination)
            _mock_response(
                200,
                {
                    "results": [
                        {
                            "id": "mtg-1",
                            "properties": {
                                "hs_meeting_title": "Q1 Kickoff",
                                "hs_meeting_body": "<p>Discussed pilot scope.</p>",
                                "hs_internal_meeting_notes": "Buyer wants Q1 launch.",
                                "hs_meeting_start_time": "2026-12-01T15:00:00Z",
                            },
                            "associations": {
                                "contacts": {"results": [{"id": "hs-ct-1"}]},
                                "companies": {"results": [{"id": "hs-comp-1"}]},
                            },
                        }
                    ],
                    "paging": {"next": {"after": "mtg-cursor-2"}},
                },
            ),
            # Meetings page 2 (empty text -> skipped)
            _mock_response(
                200,
                {
                    "results": [
                        {
                            "id": "mtg-empty",
                            "properties": {
                                "hs_meeting_title": "Empty Meeting",
                            },
                        }
                    ]
                },
            ),
            # Calls page 1 (missing associations -> preserved unlinked)
            _mock_response(
                200,
                {
                    "results": [
                        {
                            "id": "call-1",
                            "properties": {
                                "hs_call_title": "Discovery Call",
                                "hs_call_body": "Walked through pricing tiers.",
                                "hs_timestamp": "2026-12-01T17:30:00Z",
                            },
                        }
                    ]
                },
            ),
            # Notes page 1 (linked to company only)
            _mock_response(
                200,
                {
                    "results": [
                        {
                            "id": "note-1",
                            "properties": {
                                "hs_note_body": "<p>Security questionnaire requested.<br>Follow up Friday.</p>",
                                "hs_timestamp": "1796146200000",
                            },
                            "associations": {
                                "contacts": {"results": [{"id": "unknown-contact"}]},
                                "companies": {"results": [{"id": "hs-comp-1"}]},
                            },
                        }
                    ]
                },
            ),
        ]

        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": "test-hubspot-token"}, clear=True
        ), patch("app.services.hubspot.requests.Session", return_value=mock_session):
            resp = self.client.post("/api/hubspot/engagements/pull")

        self.assertEqual(resp.status_code, 200, resp.text)
        data = resp.json()
        self.assertEqual(data["meetings_fetched"], 2)
        self.assertEqual(data["calls_fetched"], 1)
        self.assertEqual(data["notes_fetched"], 1)
        self.assertEqual(data["conversations_created"], 3)
        self.assertEqual(data["conversations_updated"], 0)
        self.assertEqual(data["conversations_unchanged"], 0)
        self.assertEqual(data["conversations_skipped"], 1)
        self.assertEqual(len(data["issues"]), 1)
        self.assertEqual(data["issues"][0]["object_type"], "meeting")
        self.assertEqual(data["issues"][0]["kind"], "skipped")

        convs_resp = self.client.get("/api/conversations/")
        self.assertEqual(convs_resp.status_code, 200)
        by_hs_id = {c["hubspot_engagement_id"]: c for c in convs_resp.json()}

        mtg = by_hs_id["mtg-1"]
        self.assertEqual(mtg["source_type"], "hubspot_meeting")
        self.assertEqual(mtg["title"], "Q1 Kickoff")
        self.assertIn("Discussed pilot scope.", mtg["transcript_text"])
        self.assertIn("Buyer wants Q1 launch.", mtg["transcript_text"])
        self.assertIsNotNone(mtg["lead_id"])
        self.assertIsNotNone(mtg["company_id"])

        call = by_hs_id["call-1"]
        self.assertEqual(call["source_type"], "hubspot_call")
        self.assertIsNone(call["lead_id"])
        self.assertIsNone(call["company_id"])

        note = by_hs_id["note-1"]
        self.assertEqual(note["source_type"], "hubspot_note")
        self.assertIsNone(note["lead_id"])
        self.assertIsNotNone(note["company_id"])
        self.assertIn("Security questionnaire requested.", note["transcript_text"])

    def test_repeat_engagement_pull_is_idempotent_and_preserves_ai_fields(self) -> None:
        with Session(self.engine) as db:
            existing_conv = Conversation(
                user_id="test-user",
                title="Old Title",
                source_type="hubspot_meeting",
                hubspot_engagement_id="mtg-existing",
                transcript_text="Initial transcript body.",
                summary={
                    "executive_summary": "Existing AI summary.",
                    "key_points": ["Point A"],
                    "decisions_made": [],
                    "participant_takeaways": [],
                },
                intelligence={
                    "overall_sentiment": "Positive",
                    "engagement_level": "High",
                    "key_topics": ["Topic A"],
                    "buying_signals": [],
                    "objections_or_risks": [],
                    "pain_points": [],
                    "recommended_next_steps": ["Step 1"],
                },
            )
            db.add(existing_conv)
            db.commit()

        updated_meetings_payload = {
            "results": [
                {
                    "id": "mtg-existing",
                    "properties": {
                        "hs_meeting_title": "Updated Meeting Title",
                        "hs_meeting_body": "Updated transcript body.",
                    },
                }
            ]
        }
        empty_payload = {"results": []}

        mock_session = MagicMock()
        mock_session.__enter__.return_value = mock_session
        mock_session.get.side_effect = [
            # First repeat pull (body changed -> updated)
            _mock_response(200, updated_meetings_payload),
            _mock_response(200, empty_payload),
            _mock_response(200, empty_payload),
            # Second repeat pull (identical -> unchanged)
            _mock_response(200, updated_meetings_payload),
            _mock_response(200, empty_payload),
            _mock_response(200, empty_payload),
        ]

        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": "test-hubspot-token"}, clear=True
        ), patch("app.services.hubspot.requests.Session", return_value=mock_session):
            first = self.client.post("/api/hubspot/engagements/pull").json()
            second = self.client.post("/api/hubspot/engagements/pull").json()

        self.assertEqual(first["conversations_created"], 0)
        self.assertEqual(first["conversations_updated"], 1)
        self.assertEqual(first["conversations_unchanged"], 0)

        self.assertEqual(second["conversations_created"], 0)
        self.assertEqual(second["conversations_updated"], 0)
        self.assertEqual(second["conversations_unchanged"], 1)

        with Session(self.engine) as db:
            rows = (
                db.query(Conversation)
                .filter(Conversation.hubspot_engagement_id == "mtg-existing")
                .all()
            )
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0].title, "Updated Meeting Title")
            self.assertEqual(rows[0].summary["executive_summary"], "Existing AI summary.")
            self.assertEqual(rows[0].intelligence["overall_sentiment"], "Positive")

    def test_engagement_pull_sanitizes_api_errors_and_missing_token(self) -> None:
        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": ""}, clear=True
        ), patch("app.services.hubspot.requests.Session") as session_cls:
            missing_resp = self.client.post("/api/hubspot/engagements/pull")
        self.assertEqual(missing_resp.status_code, 503)
        session_cls.assert_not_called()

        secret = "pat-na1-secret-token-xyz"
        mock_session = MagicMock()
        mock_session.__enter__.return_value = mock_session
        mock_session.get.return_value = _mock_response(
            403, {"message": f"Forbidden with {secret}"}
        )
        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": secret}, clear=True
        ), patch("app.services.hubspot.requests.Session", return_value=mock_session):
            err_resp = self.client.post("/api/hubspot/engagements/pull")
        self.assertEqual(err_resp.status_code, 502)
        self.assertNotIn(secret, err_resp.text)


if __name__ == "__main__":
    unittest.main()
