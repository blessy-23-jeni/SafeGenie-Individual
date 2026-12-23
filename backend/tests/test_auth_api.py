import os
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.security import create_access_token, verify_password
from app.database.connection import Base, get_db
from app.database.migrations import migrate_additive_columns
from app.models.user import RevokedToken, User
from app.routers.ai import router as ai_router
from app.routers.auth import router as auth_router
from app.routers.companies import router as companies_router
from app.routers.conversations import router as conversations_router
from app.routers.dashboard import router as dashboard_router
from app.routers.hubspot import router as hubspot_router
from app.routers.leads import router as leads_router
from app.routers.notifications import router as notifications_router
from app.routers.sales import router as sales_router


class AuthApiTests(unittest.TestCase):
    def setUp(self) -> None:
        env_patcher = patch.dict(
            os.environ,
            {
                "JWT_SECRET_KEY": "unit-test-only-jwt-signing-secret-key-0123456789",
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

    def _register(
        self,
        *,
        full_name: str = "Priya Sharma",
        email: str = "priya@example.com",
        password: str = "SecurePass123",
        confirm_password: str = "SecurePass123",
    ):
        return self.client.post(
            "/api/auth/register",
            json={
                "full_name": full_name,
                "email": email,
                "password": password,
                "confirm_password": confirm_password,
            },
        )

    def test_successful_registration_hashes_password_and_returns_token(self) -> None:
        res = self._register(email="Priya@Example.COM")
        self.assertEqual(res.status_code, 201, res.text)
        body = res.json()
        self.assertTrue(body["access_token"])
        self.assertEqual(body["token_type"], "bearer")
        self.assertEqual(body["user"]["full_name"], "Priya Sharma")
        self.assertEqual(body["user"]["email"], "priya@example.com")
        self.assertNotIn("password_hash", body["user"])
        self.assertNotIn("password", body["user"])

        with Session(self.engine) as db:
            db_user = db.query(User).filter(User.email == "priya@example.com").first()
            self.assertIsNotNone(db_user)
            assert db_user is not None
            self.assertNotEqual(db_user.password_hash, "SecurePass123")
            self.assertTrue(db_user.password_hash.startswith("scrypt$"))
            self.assertTrue(verify_password("SecurePass123", db_user.password_hash))
            self.assertFalse(verify_password("WrongPass123", db_user.password_hash))

    def test_duplicate_email_registration_is_rejected(self) -> None:
        first = self._register(email="dup@example.com")
        self.assertEqual(first.status_code, 201)

        second = self._register(email="DUP@example.com")
        self.assertEqual(second.status_code, 409)
        self.assertIn("already exists", second.json()["detail"].lower())

    def test_invalid_email_and_password_validation_errors(self) -> None:
        bad_email = self._register(email="not-an-email")
        self.assertEqual(bad_email.status_code, 422)

        weak_pw = self._register(password="weak", confirm_password="weak")
        self.assertEqual(weak_pw.status_code, 422)

        mismatch = self._register(
            password="SecurePass123",
            confirm_password="DifferentPass123",
        )
        self.assertEqual(mismatch.status_code, 422)

    def test_login_success_and_incorrect_credentials(self) -> None:
        reg = self._register(
            email="login@example.com",
            password="LoginPass99",
            confirm_password="LoginPass99",
        )
        self.assertEqual(reg.status_code, 201, reg.text)

        bad_pw = self.client.post(
            "/api/auth/login",
            json={"email": "login@example.com", "password": "WrongPassword1"},
        )
        self.assertEqual(bad_pw.status_code, 401)

        unknown = self.client.post(
            "/api/auth/login",
            json={"email": "nobody@example.com", "password": "LoginPass99"},
        )
        self.assertEqual(unknown.status_code, 401)

        ok = self.client.post(
            "/api/auth/login",
            json={"email": "LOGIN@example.com", "password": "LoginPass99"},
        )
        self.assertEqual(ok.status_code, 200, ok.text)
        token = ok.json()["access_token"]
        me = self.client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["email"], "login@example.com")

    def test_expired_and_invalid_jwt_rejected(self) -> None:
        reg = self._register(email="exp@example.com")
        user_id = reg.json()["user"]["id"]

        expired_token, _ = create_access_token(
            user_id=user_id,
            email="exp@example.com",
            expires_delta_seconds=-10,
        )
        exp_res = self.client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {expired_token}"},
        )
        self.assertEqual(exp_res.status_code, 401)
        self.assertIn("expired", exp_res.json()["detail"].lower())

        tampered = expired_token[:-4] + "abcd"
        tampered_res = self.client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {tampered}"},
        )
        self.assertEqual(tampered_res.status_code, 401)

    def test_protected_workspace_routes_require_valid_auth(self) -> None:
        protected_gets = [
            "/api/auth/me",
            "/api/leads/",
            "/api/companies/",
            "/api/dashboard/",
            "/api/ai/summary",
            "/api/conversations/",
            "/api/hubspot/status",
            "/api/notifications/",
            "/api/sales/dashboard",
        ]
        for path in protected_gets:
            res = self.client.get(path)
            self.assertEqual(res.status_code, 401, f"Expected 401 for {path}")

        reg = self._register(email="authed@example.com")
        token = reg.json()["access_token"]
        authed_res = self.client.get(
            "/api/leads/",
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(authed_res.status_code, 200)

    def test_logout_revokes_token_and_clears_access(self) -> None:
        reg = self._register(email="logout@example.com")
        token = reg.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        before = self.client.get("/api/auth/me", headers=headers)
        self.assertEqual(before.status_code, 200)

        out = self.client.post("/api/auth/logout", headers=headers)
        self.assertEqual(out.status_code, 200)

        after = self.client.get("/api/auth/me", headers=headers)
        self.assertEqual(after.status_code, 401)

        with Session(self.engine) as db:
            self.assertEqual(db.query(RevokedToken).count(), 1)

    def test_additive_migration_creates_auth_tables_safely(self) -> None:
        mig_engine = create_engine("sqlite://")
        migrate_additive_columns(mig_engine)
        tables = set(inspect(mig_engine).get_table_names())
        self.assertIn("users", tables)
        self.assertIn("revoked_tokens", tables)
        mig_engine.dispose()
