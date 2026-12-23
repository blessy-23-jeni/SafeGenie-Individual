import os
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.security import get_current_user
from app.database.connection import Base, get_db
from app.database.migrations import migrate_additive_columns
from app.models.company import Company
from app.models.lead import Lead
from app.models.notification import Notification
from app.models.user import User
from app.routers.companies import router as companies_router
from app.routers.hubspot import router as hubspot_router
from app.routers.leads import router as leads_router
from app.services.hubspot import (
    HubSpotConfigurationError,
    get_hubspot_status,
    map_hubspot_status,
    pull_hubspot_data,
)


def _mock_response(status_code: int, payload: dict | None = None, headers: dict | None = None):
    resp = MagicMock()
    resp.status_code = status_code
    resp.headers = headers or {}
    if payload is None:
        resp.json.side_effect = ValueError("No JSON")
    else:
        resp.json.return_value = payload
    return resp


class HubSpotIntegrationTests(unittest.TestCase):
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
        self.app.include_router(companies_router)
        self.app.include_router(leads_router)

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

    def test_missing_token_fails_without_network_call(self) -> None:
        with patch.dict(os.environ, {"HUBSPOT_ACCESS_TOKEN": ""}, clear=True), patch(
            "app.services.hubspot.requests.Session"
        ) as session_cls:
            with self.assertRaises(HubSpotConfigurationError):
                get_hubspot_status()
            response = self.client.get("/api/hubspot/status")
            self.assertEqual(response.status_code, 503)

        session_cls.assert_not_called()

    def test_status_endpoint_verifies_real_auth_without_leaking_token(self) -> None:
        secret = "pat-na1-secret-should-never-appear"
        mock_session = MagicMock()
        mock_session.__enter__.return_value = mock_session
        mock_session.get.side_effect = [
            _mock_response(
                200,
                {
                    "portalId": 123456,
                    "accountType": "STANDARD",
                    "uiDomain": "app.hubspot.com",
                },
            ),
            _mock_response(200, {"results": []}),
            _mock_response(200, {"results": []}),
        ]

        with patch.dict(os.environ, {"HUBSPOT_ACCESS_TOKEN": secret}, clear=True), patch(
            "app.services.hubspot.requests.Session", return_value=mock_session
        ):
            response = self.client.get("/api/hubspot/status")

        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertTrue(body["connected"])
        self.assertEqual(body["portal_id"], 123456)
        self.assertTrue(body["scopes_verified"]["contacts_read"])
        self.assertTrue(body["scopes_verified"]["companies_read"])
        self.assertNotIn(secret, response.text)

    def test_status_sanitizes_upstream_auth_failures(self) -> None:
        secret = "pat-na1-bad-token-value"
        mock_session = MagicMock()
        mock_session.__enter__.return_value = mock_session
        mock_session.get.return_value = _mock_response(
            401,
            {"message": f"Invalid token {secret}"},
        )

        with patch.dict(os.environ, {"HUBSPOT_ACCESS_TOKEN": secret}, clear=True), patch(
            "app.services.hubspot.requests.Session", return_value=mock_session
        ):
            response = self.client.get("/api/hubspot/status")

        self.assertEqual(response.status_code, 502)
        self.assertNotIn(secret, response.text)
        self.assertIn("credentials", response.json()["detail"].lower())

    def test_status_mapping_uses_only_valid_salesgenie_statuses_with_new_fallback(self) -> None:
        self.assertEqual(map_hubspot_status("QUALIFIED", None), "QUALIFIED")
        self.assertEqual(map_hubspot_status("IN_PROGRESS", None), "CONTACTED")
        self.assertEqual(map_hubspot_status(None, "customer"), "CONVERTED")
        self.assertEqual(map_hubspot_status(None, "salesqualifiedlead"), "QUALIFIED")
        self.assertEqual(map_hubspot_status("UNKNOWN_CUSTOM_VAL", "other"), "NEW")
        self.assertEqual(map_hubspot_status(None, None), "NEW")

    def test_pull_sync_paginates_preserves_existing_data_and_handles_duplicates(self) -> None:
        with Session(self.engine) as db:
            existing_company = Company(
                user_id="test-user",
                company_name="Existing Co",
                industry="Custom Local Industry",
                description="Local sales notes on company",
                business_needs="Keep this untouched",
            )
            db.add(existing_company)
            db.flush()
            existing_lead = Lead(
                user_id="test-user",
                first_name="LocalFirst",
                last_name="LocalLast",
                email="existing@example.com",
                company_name="Existing Co",
                company_id=existing_company.id,
                job_title="VP Sales",
                status="QUALIFIED",
                notes="Important local qualification notes",
            )
            db.add(existing_lead)
            db.commit()

        mock_session = MagicMock()
        mock_session.__enter__.return_value = mock_session
        mock_session.get.side_effect = [
            # Companies page 1 (with next cursor)
            _mock_response(
                200,
                {
                    "results": [
                        {
                            "id": "comp-1",
                            "properties": {
                                "name": "Existing Co",
                                "industry": "HubSpot Industry",
                                "domain": "existingco.example",
                                "numberofemployees": "120",
                                "city": "Toronto",
                                "country": "Canada",
                            },
                        }
                    ],
                    "paging": {"next": {"after": "cursor-1"}},
                },
            ),
            # Companies page 2
            _mock_response(
                200,
                {
                    "results": [
                        {
                            "id": "comp-2",
                            "properties": {
                                "name": "Paged HubSpot Corp",
                                "industry": "Software",
                                "website": "https://paged.example.com",
                                "numberofemployees": "25",
                            },
                        }
                    ]
                },
            ),
            # Contacts page 1
            _mock_response(
                200,
                {
                    "results": [
                        {
                            "id": "ct-1",
                            "properties": {
                                "firstname": "ChangedInHS",
                                "lastname": "ShouldNotOverwriteLocal",
                                "email": "EXISTING@example.com",
                                "phone": "+1-555-0101",
                                "hs_lead_status": "NEW",
                            },
                        },
                        {
                            "id": "ct-2",
                            "properties": {
                                "firstname": "Ada",
                                "lastname": "Lovelace",
                                "email": "ada@paged.example.com",
                                "jobtitle": "CTO",
                                "hs_lead_status": "IN_PROGRESS",
                            },
                            "associations": {
                                "companies": {"results": [{"id": "comp-2"}]}
                            },
                        },
                        {
                            "id": "ct-3-dup",
                            "properties": {
                                "firstname": "AdaDup",
                                "lastname": "Duplicate",
                                "email": "ADA@paged.example.com",
                            },
                        },
                        {
                            "id": "ct-4-noemail",
                            "properties": {
                                "firstname": "No",
                                "lastname": "Email",
                            },
                        },
                    ]
                },
            ),
        ]

        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": "test-hubspot-token"}, clear=True
        ), patch("app.services.hubspot.requests.Session", return_value=mock_session):
            response = self.client.post("/api/hubspot/sync/pull")

        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        self.assertEqual(data["companies_fetched"], 2)
        self.assertEqual(data["companies_created"], 1)
        self.assertEqual(data["companies_updated"], 1)
        self.assertEqual(data["contacts_fetched"], 4)
        self.assertEqual(data["leads_created"], 1)
        self.assertEqual(data["leads_updated"], 1)
        self.assertEqual(data["leads_skipped"], 2)
        self.assertEqual(data["duplicate_count"], 1)

        with Session(self.engine) as db:
            comp_existing = (
                db.query(Company).filter(Company.company_name == "Existing Co").first()
            )
            self.assertIsNotNone(comp_existing)
            # Preserved existing non-empty local values while filling empty ones
            self.assertEqual(comp_existing.industry, "Custom Local Industry")
            self.assertEqual(comp_existing.business_needs, "Keep this untouched")
            self.assertEqual(comp_existing.website, "https://existingco.example/")
            self.assertEqual(comp_existing.employee_count, 120)
            self.assertEqual(comp_existing.company_size, "51-200")
            self.assertEqual(comp_existing.location, "Toronto, Canada")
            self.assertEqual(comp_existing.hubspot_id, "comp-1")

            comp_new = (
                db.query(Company)
                .filter(Company.company_name == "Paged HubSpot Corp")
                .first()
            )
            self.assertIsNotNone(comp_new)
            self.assertEqual(comp_new.company_size, "11-50")

            lead_existing = (
                db.query(Lead).filter(Lead.email == "existing@example.com").first()
            )
            self.assertIsNotNone(lead_existing)
            # Preserved existing local name, status, notes; backfilled blank phone
            self.assertEqual(lead_existing.first_name, "LocalFirst")
            self.assertEqual(lead_existing.last_name, "LocalLast")
            self.assertEqual(lead_existing.status, "QUALIFIED")
            self.assertEqual(lead_existing.notes, "Important local qualification notes")
            self.assertEqual(lead_existing.phone, "+1-555-0101")
            self.assertEqual(lead_existing.hubspot_id, "ct-1")

            lead_new = db.query(Lead).filter(Lead.email == "ada@paged.example.com").first()
            self.assertIsNotNone(lead_new)
            self.assertEqual(lead_new.company_id, comp_new.id)
            self.assertEqual(lead_new.status, "CONTACTED")

            notif = (
                db.query(Notification)
                .filter(Notification.event_type == "HUBSPOT_SYNC_COMPLETED")
                .first()
            )
            self.assertIsNotNone(notif)

    def test_pull_sync_rolls_back_on_commit_failure(self) -> None:
        mock_session = MagicMock()
        mock_session.__enter__.return_value = mock_session
        mock_session.get.side_effect = [
            _mock_response(200, {"results": []}),
            _mock_response(
                200,
                {
                    "results": [
                        {
                            "id": "ct-rollback",
                            "properties": {
                                "firstname": "Rollback",
                                "lastname": "Case",
                                "email": "rollback@example.com",
                            },
                        }
                    ]
                },
            ),
        ]

        with Session(self.engine) as db:
            with patch.dict(
                os.environ, {"HUBSPOT_ACCESS_TOKEN": "test-hubspot-token"}, clear=True
            ), patch(
                "app.services.hubspot.requests.Session", return_value=mock_session
            ), patch.object(
                db, "commit", side_effect=SQLAlchemyError("commit failed")
            ), patch.object(
                db, "rollback", wraps=db.rollback
            ) as rollback_spy:
                with self.assertRaises(Exception):
                    pull_hubspot_data(db)
                rollback_spy.assert_called_once()

            self.assertIsNone(
                db.query(Lead).filter(Lead.email == "rollback@example.com").first()
            )

    def test_additive_migration_adds_hubspot_columns_safely(self) -> None:
        legacy_engine = create_engine("sqlite://")
        with legacy_engine.begin() as conn:
            conn.execute(
                text(
                    "CREATE TABLE companies (id VARCHAR(36) PRIMARY KEY, "
                    "company_name VARCHAR(255) NOT NULL UNIQUE, industry VARCHAR(120), "
                    "website VARCHAR(500), company_size VARCHAR(100), location VARCHAR(255), "
                    "description TEXT, business_needs TEXT, created_at DATETIME)"
                )
            )
            conn.execute(
                text(
                    "CREATE TABLE leads (id VARCHAR(36) PRIMARY KEY, "
                    "first_name VARCHAR(100) NOT NULL, last_name VARCHAR(100) NOT NULL, "
                    "email VARCHAR(255) NOT NULL, company_name VARCHAR(255) NOT NULL, "
                    "job_title VARCHAR(150), status VARCHAR(30) NOT NULL, "
                    "notes TEXT, created_at DATETIME)"
                )
            )
        migrate_additive_columns(legacy_engine)
        company_cols = {
            c["name"] for c in inspect(legacy_engine).get_columns("companies")
        }
        lead_cols = {c["name"] for c in inspect(legacy_engine).get_columns("leads")}
        self.assertTrue({"hubspot_id", "hubspot_synced_at"}.issubset(company_cols))
        self.assertTrue({"hubspot_id", "hubspot_synced_at"}.issubset(lead_cols))
        legacy_engine.dispose()

    def test_company_api_exposes_hubspot_metadata_and_repeat_pull_tracks_unchanged(self) -> None:
        companies_payload = {
            "results": [
                {
                    "id": "hs-comp-1",
                    "properties": {
                        "name": "HubSpot",
                        "domain": "hubspot.com",
                        "website": "hubspot.com",
                    },
                }
            ]
        }
        contacts_payload = {
            "results": [
                {
                    "id": "hs-ct-1",
                    "properties": {
                        "firstname": "Maria",
                        "lastname": "Johnson",
                        "email": "maria@hubspot.com",
                        "company": "HubSpot",
                    },
                    "associations": {
                        "companies": {"results": [{"id": "hs-comp-1"}]}
                    },
                },
                {
                    "id": "hs-ct-2",
                    "properties": {
                        "firstname": "Brian",
                        "lastname": "Halligan",
                        "email": "bh@hubspot.com",
                        "company": "HubSpot",
                    },
                    "associations": {
                        "companies": {"results": [{"id": "hs-comp-1"}]}
                    },
                },
            ]
        }

        mock_session = MagicMock()
        mock_session.__enter__.return_value = mock_session
        mock_session.get.side_effect = [
            _mock_response(200, companies_payload),
            _mock_response(200, contacts_payload),
            _mock_response(200, companies_payload),
            _mock_response(200, contacts_payload),
        ]

        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": "test-hubspot-token"}, clear=True
        ), patch("app.services.hubspot.requests.Session", return_value=mock_session):
            first = self.client.post("/api/hubspot/sync/pull")
            self.assertEqual(first.status_code, 200, first.text)
            first_data = first.json()
            self.assertEqual(first_data["companies_created"], 1)
            self.assertEqual(first_data["companies_unchanged"], 0)
            self.assertEqual(first_data["leads_created"], 2)
            self.assertEqual(first_data["leads_unchanged"], 0)

            companies_resp = self.client.get("/api/companies/")
            self.assertEqual(companies_resp.status_code, 200, companies_resp.text)
            companies_list = companies_resp.json()
            self.assertEqual(len(companies_list), 1)
            self.assertEqual(companies_list[0]["company_name"], "HubSpot")
            self.assertEqual(companies_list[0]["lead_count"], 2)
            self.assertEqual(companies_list[0]["hubspot_id"], "hs-comp-1")
            self.assertIsNotNone(companies_list[0]["hubspot_synced_at"])

            single_resp = self.client.get(f"/api/companies/{companies_list[0]['id']}")
            self.assertEqual(single_resp.status_code, 200)
            self.assertEqual(single_resp.json()["hubspot_id"], "hs-comp-1")
            self.assertIsNotNone(single_resp.json()["hubspot_synced_at"])

            second = self.client.post("/api/hubspot/sync/pull")
            self.assertEqual(second.status_code, 200, second.text)
            second_data = second.json()
            self.assertEqual(second_data["companies_fetched"], 1)
            self.assertEqual(second_data["companies_created"], 0)
            self.assertEqual(second_data["companies_updated"], 0)
            self.assertEqual(second_data["companies_unchanged"], 1)
            self.assertEqual(second_data["companies_skipped"], 0)
            self.assertEqual(second_data["contacts_fetched"], 2)
            self.assertEqual(second_data["leads_created"], 0)
            self.assertEqual(second_data["leads_updated"], 0)
            self.assertEqual(second_data["leads_unchanged"], 2)
            self.assertEqual(second_data["leads_skipped"], 0)

    def test_create_lead_syncs_new_contact_to_hubspot_and_persists_id(self) -> None:
        mock_session = MagicMock()
        mock_session.__enter__.return_value = mock_session
        mock_session.post.side_effect = [
            _mock_response(200, {"results": []}),
            _mock_response(201, {"id": "hs-created-9001"}),
            _mock_response(
                200,
                {
                    "results": [
                        {
                            "id": "hs-comp-77",
                            "properties": {"name": "Acme Corp"},
                        }
                    ]
                },
            ),
        ]
        mock_session.put.return_value = _mock_response(200, {"results": []})

        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": "test-hubspot-token"}, clear=True
        ), patch("app.services.hubspot.requests.Session", return_value=mock_session):
            resp = self.client.post(
                "/api/leads/",
                json={
                    "first_name": "Clara",
                    "last_name": "Lin",
                    "email": "Clara.Lin@Acme.example",
                    "phone": "+1-555-0199",
                    "company_name": "Acme Corp",
                    "job_title": "VP Revenue",
                    "status": "NEW",
                    "notes": "Requested demo",
                },
            )

        self.assertEqual(resp.status_code, 201, resp.text)
        body = resp.json()
        self.assertEqual(body["email"], "clara.lin@acme.example")
        self.assertEqual(body["hubspot_id"], "hs-created-9001")
        self.assertIsNotNone(body["hubspot_synced_at"])
        self.assertTrue(body["hubspot_synced"])
        self.assertEqual(body["hubspot_sync_status"], "synced")
        self.assertIsNone(body["hubspot_sync_error"])
        self.assertIsNone(body["hubspot_sync_warning"])

        self.assertEqual(mock_session.post.call_count, 3)
        create_call = mock_session.post.call_args_list[1]
        self.assertIn("/crm/v3/objects/contacts", create_call.args[0])
        self.assertEqual(
            create_call.kwargs["json"]["properties"],
            {
                "email": "clara.lin@acme.example",
                "firstname": "Clara",
                "lastname": "Lin",
                "company": "Acme Corp",
                "phone": "+1-555-0199",
                "jobtitle": "VP Revenue",
            },
        )
        mock_session.put.assert_called_once()
        self.assertIn(
            "/crm/v4/objects/contacts/hs-created-9001/associations/default/companies/hs-comp-77",
            mock_session.put.call_args.args[0],
        )

        with Session(self.engine) as db:
            saved = db.query(Lead).filter(Lead.id == body["id"]).first()
            self.assertIsNotNone(saved)
            self.assertEqual(saved.hubspot_id, "hs-created-9001")
            self.assertIsNotNone(saved.hubspot_synced_at)

    def test_create_lead_deduplicates_existing_hubspot_contact_by_email(self) -> None:
        mock_session = MagicMock()
        mock_session.__enter__.return_value = mock_session
        mock_session.post.side_effect = [
            _mock_response(200, {"results": [{"id": "hs-existing-42"}]}),
            _mock_response(200, {"results": []}),
        ]

        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": "test-hubspot-token"}, clear=True
        ), patch("app.services.hubspot.requests.Session", return_value=mock_session):
            resp = self.client.post(
                "/api/leads/",
                json={
                    "first_name": "Elena",
                    "last_name": "Rostova",
                    "email": "elena@partner.example",
                    "company_name": "Partner Co",
                    "status": "NEW",
                },
            )

        self.assertEqual(resp.status_code, 201, resp.text)
        body = resp.json()
        self.assertEqual(body["hubspot_id"], "hs-existing-42")
        self.assertTrue(body["hubspot_synced"])
        self.assertEqual(body["hubspot_sync_status"], "linked")
        self.assertIn("no valid hubspot company record", body["hubspot_sync_warning"].lower())

        post_urls = [call.args[0] for call in mock_session.post.call_args_list]
        self.assertFalse(any(url.endswith("/crm/v3/objects/contacts") for url in post_urls))
        mock_session.put.assert_not_called()

    def test_create_lead_skips_association_when_company_missing_id_or_name(self) -> None:
        mock_session = MagicMock()
        mock_session.__enter__.return_value = mock_session
        mock_session.post.side_effect = [
            _mock_response(200, {"results": []}),
            _mock_response(201, {"id": "hs-created-501"}),
            # Malformed company search record missing 'id'
            _mock_response(200, {"results": [{"properties": {"name": "Broken Co"}}]}),
        ]

        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": "test-hubspot-token"}, clear=True
        ), patch("app.services.hubspot.requests.Session", return_value=mock_session):
            resp = self.client.post(
                "/api/leads/",
                json={
                    "first_name": "Liam",
                    "last_name": "Grant",
                    "email": "liam@broken.example",
                    "company_name": "Broken Co",
                    "status": "NEW",
                },
            )

        self.assertEqual(resp.status_code, 201, resp.text)
        body = resp.json()
        self.assertTrue(body["hubspot_synced"])
        self.assertEqual(body["hubspot_id"], "hs-created-501")
        self.assertIsNone(body["hubspot_sync_error"])
        self.assertIn("no valid hubspot company record", body["hubspot_sync_warning"].lower())
        mock_session.put.assert_not_called()

    def test_create_lead_never_passes_company_name_as_id_and_survives_assoc_error(self) -> None:
        with Session(self.engine) as db:
            # Simulate bad/corrupted non-ID company string matching company name
            db.add(Company(company_name="ShadowCo", hubspot_id="ShadowCo"))
            db.commit()

        mock_session = MagicMock()
        mock_session.__enter__.return_value = mock_session
        mock_session.post.side_effect = [
            _mock_response(200, {"results": []}),
            _mock_response(201, {"id": "hs-created-700"}),
            _mock_response(
                200,
                {"results": [{"id": "hs-shadow-99", "properties": {"name": "ShadowCo"}}]},
            ),
        ]
        mock_session.put.return_value = _mock_response(500, {"message": "Assoc down"})

        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": "test-hubspot-token"}, clear=True
        ), patch("app.services.hubspot.requests.Session", return_value=mock_session):
            resp = self.client.post(
                "/api/leads/",
                json={
                    "first_name": "Maya",
                    "last_name": "Chen",
                    "email": "maya@shadow.example",
                    "company_name": "ShadowCo",
                    "status": "NEW",
                },
            )

        self.assertEqual(resp.status_code, 201, resp.text)
        body = resp.json()
        self.assertTrue(body["hubspot_synced"])
        self.assertEqual(body["hubspot_id"], "hs-created-700")
        self.assertIsNone(body["hubspot_sync_error"])
        self.assertIn("company association could not be completed", body["hubspot_sync_warning"].lower())
        mock_session.put.assert_called_once()
        self.assertIn(
            "/crm/v4/objects/contacts/hs-created-700/associations/default/companies/hs-shadow-99",
            mock_session.put.call_args.args[0],
        )
        self.assertNotIn("companies/ShadowCo", mock_session.put.call_args.args[0])

    def test_create_lead_preserves_local_record_when_hubspot_fails(self) -> None:
        secret = "pat-na1-secret-must-not-leak"
        mock_session = MagicMock()
        mock_session.__enter__.return_value = mock_session
        mock_session.post.return_value = _mock_response(
            503,
            {"message": f"Upstream outage {secret}"},
        )

        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": secret}, clear=True
        ), patch("app.services.hubspot.requests.Session", return_value=mock_session):
            resp = self.client.post(
                "/api/leads/",
                json={
                    "first_name": "Noah",
                    "last_name": "Patel",
                    "email": "noah@fallback.example",
                    "company_name": "Fallback Labs",
                    "status": "NEW",
                },
            )

        self.assertEqual(resp.status_code, 201, resp.text)
        body = resp.json()
        self.assertFalse(body["hubspot_synced"])
        self.assertEqual(body["hubspot_sync_status"], "failed")
        self.assertIn("temporarily unavailable", body["hubspot_sync_error"].lower())
        self.assertIsNone(body["hubspot_id"])
        self.assertNotIn(secret, resp.text)

        with Session(self.engine) as db:
            saved = db.query(Lead).filter(Lead.email == "noah@fallback.example").first()
            self.assertIsNotNone(saved)
            self.assertEqual(saved.company_name, "Fallback Labs")

    def test_pull_sync_falls_back_to_domain_when_hubspot_company_name_is_null(self) -> None:
        companies_payload = {
            "results": [
                {
                    "id": "376178271983",
                    "properties": {
                        "hs_object_id": "376178271983",
                        "name": None,
                        "domain": "example.com",
                        "website": "example.com",
                    },
                },
                {
                    "id": "376178271984",
                    "properties": {
                        "hs_object_id": "376178271984",
                        "name": None,
                        "domain": None,
                        "website": None,
                    },
                },
            ]
        }
        contacts_payload = {
            "results": [
                {
                    "id": "hs-ct-domain",
                    "properties": {
                        "firstname": "Taylor",
                        "lastname": "Brooks",
                        "email": "taylor@example.com",
                    },
                    "associations": {
                        "companies": {"results": [{"id": "376178271983"}]}
                    },
                }
            ]
        }

        mock_session = MagicMock()
        mock_session.__enter__.return_value = mock_session
        mock_session.get.side_effect = [
            _mock_response(200, companies_payload),
            _mock_response(200, contacts_payload),
            _mock_response(200, companies_payload),
            _mock_response(200, contacts_payload),
        ]

        with patch.dict(
            os.environ, {"HUBSPOT_ACCESS_TOKEN": "test-hubspot-token"}, clear=True
        ), patch("app.services.hubspot.requests.Session", return_value=mock_session):
            first = self.client.post("/api/hubspot/sync/pull")
            self.assertEqual(first.status_code, 200, first.text)
            first_data = first.json()
            self.assertEqual(first_data["companies_fetched"], 2)
            self.assertEqual(first_data["companies_created"], 1)
            self.assertEqual(first_data["companies_skipped"], 1)
            self.assertEqual(first_data["leads_created"], 1)
            self.assertEqual(len(first_data["issues"]), 1)
            self.assertEqual(first_data["issues"][0]["hubspot_id"], "376178271984")
            self.assertIn("missing a name and domain/website", first_data["issues"][0]["reason"].lower())

            second = self.client.post("/api/hubspot/sync/pull")
            self.assertEqual(second.status_code, 200, second.text)
            second_data = second.json()
            self.assertEqual(second_data["companies_created"], 0)
            self.assertEqual(second_data["companies_unchanged"], 1)
            self.assertEqual(second_data["companies_skipped"], 1)
            self.assertEqual(second_data["leads_created"], 0)
            self.assertEqual(second_data["leads_unchanged"], 1)

        with Session(self.engine) as db:
            comp = (
                db.query(Company)
                .filter(Company.hubspot_id == "376178271983")
                .first()
            )
            self.assertIsNotNone(comp)
            self.assertEqual(comp.company_name, "example.com")
            self.assertEqual(comp.website, "https://example.com/")
            lead = db.query(Lead).filter(Lead.email == "taylor@example.com").first()
            self.assertIsNotNone(lead)
            self.assertEqual(lead.company_id, comp.id)


if __name__ == "__main__":
    unittest.main()
