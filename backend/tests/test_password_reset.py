import hashlib
import os
import smtplib
import unittest
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.rate_limit import rate_limiter
from app.core.security import verify_password
from app.database.connection import Base, get_db
from app.database.migrations import migrate_additive_columns
from app.models.user import PasswordResetToken, User
from app.routers.auth import router as auth_router
from app.routers.leads import router as leads_router


class PasswordResetTests(unittest.TestCase):
    def setUp(self) -> None:
        rate_limiter.reset()
        env_patcher = patch.dict(
            os.environ,
            {
                "JWT_SECRET_KEY": "password-reset-unit-test-secret-0123456789",
                "JWT_EXPIRE_MINUTES": "60",
                "FRONTEND_APP_URL": "http://localhost:5173",
                "PASSWORD_RESET_EXPIRE_MINUTES": "15",
                "FORGOT_PASSWORD_RATE_LIMIT_MAX": "5",
                "FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS": "900",
                "RESET_PASSWORD_RATE_LIMIT_MAX": "10",
                "RESET_PASSWORD_RATE_LIMIT_WINDOW_SECONDS": "900",
                "SMTP_HOST": "smtp.example.test",
                "SMTP_PORT": "587",
                "SMTP_USERNAME": "mailer@example.test",
                "SMTP_PASSWORD": "smtp-test-password",
                "SMTP_FROM_EMAIL": "no-reply@example.test",
                "SMTP_USE_TLS": "true",
                "SMTP_USE_SSL": "false",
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
        self.app.include_router(auth_router)
        self.app.include_router(leads_router)

        def override_get_db():
            with Session(self.engine) as db:
                yield db

        self.app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(self.app)

    def tearDown(self) -> None:
        rate_limiter.reset()
        self.client.close()
        self.engine.dispose()

    def _register(
        self,
        *,
        full_name: str = "Priya Sharma",
        email: str = "priya@example.com",
        password: str = "InitialPass123",
    ) -> dict:
        resp = self.client.post(
            "/api/auth/register",
            json={
                "full_name": full_name,
                "email": email,
                "password": password,
                "confirm_password": password,
            },
        )
        self.assertEqual(resp.status_code, 201, resp.text)
        return resp.json()

    @staticmethod
    def _extract_token_from_smtp(mock_smtp: MagicMock) -> str:
        smtp_instance = mock_smtp.return_value.__enter__.return_value
        smtp_instance.send_message.assert_called_once()
        message = smtp_instance.send_message.call_args.args[0]
        plain_part = (
            message.get_body(preferencelist=("plain",))
            if message.is_multipart()
            else message
        )
        body = plain_part.get_content()
        for token_line in body.splitlines():
            if "token=" in token_line:
                parsed = urlparse(token_line.strip())
                # Token lives in fragment `#reset-password?token=...`
                fragment_query = parsed.fragment.split("?", 1)[1]
                return parse_qs(fragment_query)["token"][0]
        raise AssertionError("Reset token URL not found in email body.")

    def test_forgot_password_generic_response_for_registered_and_unregistered(self) -> None:
        reg = self._register(email="registered@example.com")
        user_id = reg["user"]["id"]

        with patch("app.services.email.smtplib.SMTP") as mock_smtp:
            resp_registered = self.client.post(
                "/api/auth/forgot-password",
                json={"email": "REGISTERED@example.com"},
            )
            resp_unknown = self.client.post(
                "/api/auth/forgot-password",
                json={"email": "notfound@example.com"},
            )

        self.assertEqual(resp_registered.status_code, 200, resp_registered.text)
        self.assertEqual(resp_unknown.status_code, 200, resp_unknown.text)
        self.assertEqual(resp_registered.json(), resp_unknown.json())
        self.assertTrue(resp_registered.json()["email_configured"])
        self.assertNotIn("token", resp_registered.text.lower().replace("reset", ""))

        # Only registered user has a hashed token in DB (never plaintext)
        raw_token = self._extract_token_from_smtp(mock_smtp)
        expected_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        with Session(self.engine) as db:
            rows = db.query(PasswordResetToken).all()
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0].user_id, user_id)
            self.assertEqual(rows[0].token_hash, expected_hash)
            self.assertNotEqual(rows[0].token_hash, raw_token)
            self.assertIsNone(rows[0].used_at)

    def test_forgot_password_unconfigured_and_smtp_failure_handling(self) -> None:
        self._register(email="user.smtp@example.com")

        # 1. Missing SMTP config returns generic safe response without pretending email was sent
        with patch.dict(os.environ, {"SMTP_HOST": "", "SMTP_FROM_EMAIL": ""}):
            unconfigured_reg = self.client.post(
                "/api/auth/forgot-password",
                json={"email": "user.smtp@example.com"},
            )
            unconfigured_unknown = self.client.post(
                "/api/auth/forgot-password",
                json={"email": "missing.smtp@example.com"},
            )
        self.assertEqual(unconfigured_reg.status_code, 200)
        self.assertEqual(unconfigured_unknown.status_code, 200)
        self.assertEqual(unconfigured_reg.json(), unconfigured_unknown.json())
        self.assertFalse(unconfigured_reg.json()["email_configured"])
        self.assertIn(
            "smtp email configuration",
            unconfigured_reg.json()["message"].lower(),
        )
        with Session(self.engine) as db:
            self.assertEqual(db.query(PasswordResetToken).count(), 0)

        # 2. Configured SMTP raising SMTPException returns 503 and rolls back unsent token
        with patch(
            "app.services.email.smtplib.SMTP",
            side_effect=smtplib.SMTPConnectError(421, "Service not available"),
        ):
            failed_delivery = self.client.post(
                "/api/auth/forgot-password",
                json={"email": "user.smtp@example.com"},
            )
        self.assertEqual(failed_delivery.status_code, 503)
        self.assertNotIn("smtp-test-password", failed_delivery.text)
        with Session(self.engine) as db:
            self.assertEqual(db.query(PasswordResetToken).count(), 0)

    def test_valid_reset_updates_scrypt_password_marks_used_and_revokes_old_sessions(
        self,
    ) -> None:
        reg = self._register(
            email="reset.flow@example.com",
            password="OldPassword123",
        )
        old_token = reg["access_token"]
        user_id = reg["user"]["id"]

        # Old token accesses protected route before reset
        me_before = self.client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {old_token}"},
        )
        self.assertEqual(me_before.status_code, 200)

        with patch("app.services.email.smtplib.SMTP") as mock_smtp:
            forgot_resp = self.client.post(
                "/api/auth/forgot-password",
                json={"email": "reset.flow@example.com"},
            )
        self.assertEqual(forgot_resp.status_code, 200)
        raw_token = self._extract_token_from_smtp(mock_smtp)

        reset_resp = self.client.post(
            "/api/auth/reset-password",
            json={
                "token": raw_token,
                "new_password": "NewStrongPassword456",
                "confirm_password": "NewStrongPassword456",
            },
        )
        self.assertEqual(reset_resp.status_code, 200, reset_resp.text)

        # Password updated via scrypt & reset token marked used
        with Session(self.engine) as db:
            user = db.get(User, user_id)
            self.assertIsNotNone(user)
            assert user is not None
            self.assertTrue(user.password_hash.startswith("scrypt$"))
            self.assertTrue(verify_password("NewStrongPassword456", user.password_hash))
            self.assertFalse(verify_password("OldPassword123", user.password_hash))
            self.assertIsNotNone(user.tokens_valid_after)

            token_row = db.query(PasswordResetToken).first()
            self.assertIsNotNone(token_row)
            assert token_row is not None
            self.assertIsNotNone(token_row.used_at)

        # Old active JWT token is rejected immediately on protected endpoints
        me_after = self.client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {old_token}"},
        )
        self.assertEqual(me_after.status_code, 401)
        leads_after = self.client.get(
            "/api/leads/",
            headers={"Authorization": f"Bearer {old_token}"},
        )
        self.assertEqual(leads_after.status_code, 401)

        # Old password no longer logs in; new password works and issues valid session
        old_login = self.client.post(
            "/api/auth/login",
            json={"email": "reset.flow@example.com", "password": "OldPassword123"},
        )
        self.assertEqual(old_login.status_code, 401)

        new_login = self.client.post(
            "/api/auth/login",
            json={"email": "reset.flow@example.com", "password": "NewStrongPassword456"},
        )
        self.assertEqual(new_login.status_code, 200, new_login.text)
        new_token = new_login.json()["access_token"]
        me_new = self.client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {new_token}"},
        )
        self.assertEqual(me_new.status_code, 200)

        # Reusing the same reset token is rejected
        reuse_resp = self.client.post(
            "/api/auth/reset-password",
            json={
                "token": raw_token,
                "new_password": "AnotherPassword789",
                "confirm_password": "AnotherPassword789",
            },
        )
        self.assertEqual(reuse_resp.status_code, 400)
        self.assertIn("already been used", reuse_resp.json()["detail"].lower())

    def test_expired_and_invalid_tokens_rejected(self) -> None:
        self._register(email="expiry.user@example.com")

        with patch("app.services.email.smtplib.SMTP") as mock_smtp:
            self.client.post(
                "/api/auth/forgot-password",
                json={"email": "expiry.user@example.com"},
            )
        raw_token = self._extract_token_from_smtp(mock_smtp)

        # Force expiration into the past
        with Session(self.engine) as db:
            row = db.query(PasswordResetToken).first()
            assert row is not None
            row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
            db.commit()

        expired_resp = self.client.post(
            "/api/auth/reset-password",
            json={
                "token": raw_token,
                "new_password": "NewStrongPassword456",
                "confirm_password": "NewStrongPassword456",
            },
        )
        self.assertEqual(expired_resp.status_code, 400)
        self.assertIn("expired", expired_resp.json()["detail"].lower())

        invalid_resp = self.client.post(
            "/api/auth/reset-password",
            json={
                "token": "completely-invalid-reset-token-0123456789",
                "new_password": "NewStrongPassword456",
                "confirm_password": "NewStrongPassword456",
            },
        )
        self.assertEqual(invalid_resp.status_code, 400)

        mismatch_resp = self.client.post(
            "/api/auth/reset-password",
            json={
                "token": raw_token,
                "new_password": "NewStrongPassword456",
                "confirm_password": "DifferentPassword456",
            },
        )
        self.assertEqual(mismatch_resp.status_code, 422)

    def test_rate_limiting_on_forgot_and_reset_password(self) -> None:
        with patch.dict(
            os.environ,
            {
                "FORGOT_PASSWORD_RATE_LIMIT_MAX": "2",
                "RESET_PASSWORD_RATE_LIMIT_MAX": "2",
            },
        ):
            with patch("app.services.email.smtplib.SMTP"):
                r1 = self.client.post(
                    "/api/auth/forgot-password",
                    json={"email": "rate1@example.com"},
                )
                r2 = self.client.post(
                    "/api/auth/forgot-password",
                    json={"email": "rate1@example.com"},
                )
                r3 = self.client.post(
                    "/api/auth/forgot-password",
                    json={"email": "rate1@example.com"},
                )
            self.assertEqual(r1.status_code, 200)
            self.assertEqual(r2.status_code, 200)
            self.assertEqual(r3.status_code, 429)
            self.assertIn("Retry-After", r3.headers)

            p1 = self.client.post(
                "/api/auth/reset-password",
                json={
                    "token": "invalid-token-value-0123456789",
                    "new_password": "ValidPassword123",
                    "confirm_password": "ValidPassword123",
                },
            )
            p2 = self.client.post(
                "/api/auth/reset-password",
                json={
                    "token": "invalid-token-value-0123456789",
                    "new_password": "ValidPassword123",
                    "confirm_password": "ValidPassword123",
                },
            )
            p3 = self.client.post(
                "/api/auth/reset-password",
                json={
                    "token": "invalid-token-value-0123456789",
                    "new_password": "ValidPassword123",
                    "confirm_password": "ValidPassword123",
                },
            )
            self.assertEqual(p1.status_code, 400)
            self.assertEqual(p2.status_code, 400)
            self.assertEqual(p3.status_code, 429)

    def test_additive_migration_creates_password_reset_table_and_column(self) -> None:
        legacy_engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        with legacy_engine.begin() as conn:
            conn.execute(
                text(
                    """
                    CREATE TABLE users (
                        id VARCHAR(36) PRIMARY KEY,
                        full_name VARCHAR(120) NOT NULL,
                        email VARCHAR(255) NOT NULL UNIQUE,
                        password_hash VARCHAR(255) NOT NULL,
                        is_active BOOLEAN NOT NULL,
                        created_at DATETIME NOT NULL
                    )
                    """
                )
            )
            conn.execute(
                text(
                    "INSERT INTO users (id, full_name, email, password_hash, is_active, created_at) "
                    "VALUES ('u-old', 'Legacy User', 'legacy@example.com', 'scrypt$x', 1, '2026-01-01 00:00:00')"
                )
            )

        migrate_additive_columns(legacy_engine)
        insp = inspect(legacy_engine)
        self.assertIn("password_reset_tokens", insp.get_table_names())
        user_cols = {c["name"] for c in insp.get_columns("users")}
        self.assertIn("tokens_valid_after", user_cols)
        with Session(legacy_engine) as db:
            legacy_user = db.get(User, "u-old")
            self.assertIsNotNone(legacy_user)
            assert legacy_user is not None
            self.assertIsNone(legacy_user.tokens_valid_after)
        legacy_engine.dispose()

    def test_placeholder_smtp_values_treated_as_unconfigured_and_ssl_supported(
        self,
    ) -> None:
        self._register(email="ssl.user@example.com")

        with patch.dict(
            os.environ,
            {
                "SMTP_HOST": "smtp.example.com",
                "SMTP_PASSWORD": "replace_with_smtp_password",
                "SMTP_FROM_EMAIL": "no-reply@example.com",
            },
        ):
            placeholder_resp = self.client.post(
                "/api/auth/forgot-password",
                json={"email": "ssl.user@example.com"},
            )
        self.assertEqual(placeholder_resp.status_code, 200)
        self.assertFalse(placeholder_resp.json()["email_configured"])

        with patch.dict(
            os.environ,
            {
                "SMTP_PORT": "465",
                "SMTP_USE_SSL": "true",
                "SMTP_USE_TLS": "false",
                "SMTP_TIMEOUT_SECONDS": "20",
            },
        ):
            with patch("app.services.email.smtplib.SMTP_SSL") as mock_ssl:
                ssl_resp = self.client.post(
                    "/api/auth/forgot-password",
                    json={"email": "ssl.user@example.com"},
                )
        self.assertEqual(ssl_resp.status_code, 200)
        self.assertTrue(ssl_resp.json()["email_configured"])
        mock_ssl.assert_called_once()
        self.assertEqual(mock_ssl.call_args.args[1], 465)
        self.assertEqual(mock_ssl.call_args.kwargs["timeout"], 20)
        self.assertIsNotNone(mock_ssl.call_args.kwargs["context"])

    def test_auth_error_refused_recipients_sandbox_mode_and_safe_logging(self) -> None:
        self._register(email="delivery.edge@example.com")

        # 1. Auth error is not swallowed, logs safely without secret/token, returns 503
        with patch("app.services.email.smtplib.SMTP") as mock_smtp:
            smtp_inst = mock_smtp.return_value.__enter__.return_value
            smtp_inst.login.side_effect = smtplib.SMTPAuthenticationError(
                535, b"Authentication credentials invalid"
            )
            with self.assertLogs("app.services.email", level="INFO") as logs:
                auth_fail = self.client.post(
                    "/api/auth/forgot-password",
                    json={"email": "delivery.edge@example.com"},
                )
        self.assertEqual(auth_fail.status_code, 503)
        joined_logs = "\n".join(logs.output)
        self.assertIn("authentication failed", joined_logs.lower())
        self.assertNotIn("smtp-test-password", joined_logs)
        self.assertNotIn("token=", joined_logs)

        # 2. Refused recipients dict returned by send_message triggers 503 and rollback
        with patch("app.services.email.smtplib.SMTP") as mock_smtp:
            smtp_inst = mock_smtp.return_value.__enter__.return_value
            smtp_inst.send_message.return_value = {
                "delivery.edge@example.com": (550, b"Mailbox unavailable")
            }
            refused_resp = self.client.post(
                "/api/auth/forgot-password",
                json={"email": "delivery.edge@example.com"},
            )
        self.assertEqual(refused_resp.status_code, 503)
        with Session(self.engine) as db:
            self.assertEqual(db.query(PasswordResetToken).count(), 0)

        # 3. Sandbox SMTP host sets sandbox_mode=True and generates RFC Date/Message-ID headers
        with patch.dict(os.environ, {"SMTP_HOST": "smtp.ethereal.email"}):
            with patch("app.services.email.smtplib.SMTP") as mock_smtp:
                smtp_inst = mock_smtp.return_value.__enter__.return_value
                smtp_inst.send_message.return_value = {}
                sandbox_reg = self.client.post(
                    "/api/auth/forgot-password",
                    json={"email": "delivery.edge@example.com"},
                )
                sandbox_unk = self.client.post(
                    "/api/auth/forgot-password",
                    json={"email": "missing.edge@example.com"},
                )
                sent_msg = smtp_inst.send_message.call_args.args[0]
        self.assertEqual(sandbox_reg.status_code, 200)
        self.assertEqual(sandbox_reg.json(), sandbox_unk.json())
        self.assertTrue(sandbox_reg.json()["sandbox_mode"])
        self.assertIsNotNone(sent_msg["Date"])
        self.assertIsNotNone(sent_msg["Message-ID"])

    def test_gmail_smtp_starttls_configuration_and_placeholder_guard(self) -> None:
        self._register(email="gmail.flow@example.com")

        # Placeholder Gmail settings are treated as unconfigured (no fake sandbox or sent message)
        with patch.dict(
            os.environ,
            {
                "SMTP_HOST": "smtp.gmail.com",
                "SMTP_PORT": "587",
                "SMTP_USERNAME": "replace_with_gmail_address",
                "SMTP_PASSWORD": "replace_with_gmail_app_password",
                "SMTP_FROM_EMAIL": "replace_with_gmail_address",
                "SMTP_USE_TLS": "true",
                "SMTP_USE_SSL": "false",
            },
        ):
            unconfigured = self.client.post(
                "/api/auth/forgot-password",
                json={"email": "gmail.flow@example.com"},
            )
        self.assertEqual(unconfigured.status_code, 200)
        self.assertFalse(unconfigured.json()["email_configured"])
        self.assertFalse(unconfigured.json()["sandbox_mode"])

        # Valid Gmail SMTP config (including spaced 16-char App Password & placeholder FROM fallback)
        # disables sandbox_mode and uses smtp.gmail.com:587 + STARTTLS
        with patch.dict(
            os.environ,
            {
                "SMTP_HOST": "smtp.gmail.com",
                "SMTP_PORT": "587",
                "SMTP_USERNAME": "sender.test@gmail.com",
                "SMTP_PASSWORD": "abcd efgh ijkl mnop",
                "SMTP_FROM_EMAIL": "replace_with_gmail_address",
                "SMTP_USE_TLS": "true",
                "SMTP_USE_SSL": "false",
                "FRONTEND_APP_URL": "http://localhost:5173",
            },
        ):
            with patch("app.services.email.smtplib.SMTP") as mock_smtp:
                smtp_inst = mock_smtp.return_value.__enter__.return_value
                smtp_inst.send_message.return_value = {}
                with self.assertLogs("app.services.email", level="INFO") as logs:
                    resp = self.client.post(
                        "/api/auth/forgot-password",
                        json={"email": "gmail.flow@example.com"},
                    )
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.json()["email_configured"])
        self.assertFalse(resp.json()["sandbox_mode"])
        mock_smtp.assert_called_once_with("smtp.gmail.com", 587, timeout=15)
        smtp_inst.starttls.assert_called_once()
        smtp_inst.login.assert_called_once_with("sender.test@gmail.com", "abcdefghijklmnop")
        joined_logs = "\n".join(logs.output)
        self.assertIn("smtp.gmail.com", joined_logs)
        self.assertNotIn("abcdefghijklmnop", joined_logs)
        self.assertNotIn("abcd efgh ijkl mnop", joined_logs)
        self.assertNotIn("token=", joined_logs)

        raw_token = self._extract_token_from_smtp(mock_smtp)
        reset_ok = self.client.post(
            "/api/auth/reset-password",
            json={
                "token": raw_token,
                "new_password": "GmailUpdatedPass123",
                "confirm_password": "GmailUpdatedPass123",
            },
        )
        self.assertEqual(reset_ok.status_code, 200)
        reuse_blocked = self.client.post(
            "/api/auth/reset-password",
            json={
                "token": raw_token,
                "new_password": "GmailUpdatedPass456",
                "confirm_password": "GmailUpdatedPass456",
            },
        )
        self.assertEqual(reuse_blocked.status_code, 400)

    def test_centralized_sender_supports_multi_provider_recipients_and_cross_user_isolation(
        self,
    ) -> None:
        from app.services.email import send_transactional_email

        gmail_reg = self._register(
            full_name="Alice Gmail",
            email="alice.test@gmail.com",
            password="AlicePass123",
        )
        yahoo_reg = self._register(
            full_name="Bob Yahoo",
            email="bob.test@yahoo.com",
            password="BobPass123",
        )
        outlook_reg = self._register(
            full_name="Carol Outlook",
            email="carol.test@outlook.com",
            password="CarolPass123",
        )

        # Single central sender delivers independent reset tokens to Gmail, Yahoo, and Outlook
        sent_messages = []
        with patch("app.services.email.smtplib.SMTP") as mock_smtp:
            smtp_inst = mock_smtp.return_value.__enter__.return_value
            smtp_inst.send_message.side_effect = lambda msg: sent_messages.append(msg) or {}

            for target_email in (
                "alice.test@gmail.com",
                "bob.test@yahoo.com",
                "carol.test@outlook.com",
            ):
                resp = self.client.post(
                    "/api/auth/forgot-password",
                    json={"email": target_email},
                )
                self.assertEqual(resp.status_code, 200, resp.text)
                self.assertTrue(resp.json()["email_configured"])
                self.assertFalse(resp.json()["sandbox_mode"])

            # Reusable helper also uses the exact same central sender without user SMTP creds
            tx_res = send_transactional_email(
                to_email="bob.test@yahoo.com",
                subject="SalesGenie Security Alert",
                text_body="Test transactional email notice.",
                email_type="security_alert",
            )
            self.assertTrue(tx_res.sent)

        self.assertEqual(len(sent_messages), 4)
        self.assertEqual(sent_messages[0]["To"], "alice.test@gmail.com")
        self.assertEqual(sent_messages[1]["To"], "bob.test@yahoo.com")
        self.assertEqual(sent_messages[2]["To"], "carol.test@outlook.com")
        self.assertEqual(sent_messages[3]["To"], "bob.test@yahoo.com")
        for msg in sent_messages:
            self.assertIn("no-reply@example.test", msg["From"])

        def extract_token(message) -> str:
            plain = message.get_body(preferencelist=("plain",)).get_content()
            for line in plain.splitlines():
                if "token=" in line:
                    frag = urlparse(line.strip()).fragment
                    return parse_qs(frag.split("?", 1)[1])["token"][0]
            raise AssertionError("Reset token missing")

        alice_token = extract_token(sent_messages[0])
        bob_token = extract_token(sent_messages[1])
        carol_token = extract_token(sent_messages[2])
        self.assertEqual(len({alice_token, bob_token, carol_token}), 3)

        # Resetting Alice with Alice's token changes ONLY Alice; Bob & Carol remain intact
        r_alice = self.client.post(
            "/api/auth/reset-password",
            json={
                "token": alice_token,
                "new_password": "AliceNewPass456",
                "confirm_password": "AliceNewPass456",
            },
        )
        self.assertEqual(r_alice.status_code, 200)

        # Alice's old JWT is revoked; Bob & Carol's sessions & old passwords remain valid
        self.assertEqual(
            self.client.get(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {gmail_reg['access_token']}"},
            ).status_code,
            401,
        )
        self.assertEqual(
            self.client.get(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {yahoo_reg['access_token']}"},
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.get(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {outlook_reg['access_token']}"},
            ).status_code,
            200,
        )

        # Alice's spent token cannot reset anything further; Bob & Carol's tokens still work independently
        self.assertEqual(
            self.client.post(
                "/api/auth/reset-password",
                json={
                    "token": alice_token,
                    "new_password": "BobHijackPass789",
                    "confirm_password": "BobHijackPass789",
                },
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.post(
                "/api/auth/reset-password",
                json={
                    "token": bob_token,
                    "new_password": "BobNewPass456",
                    "confirm_password": "BobNewPass456",
                },
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.post(
                "/api/auth/reset-password",
                json={
                    "token": carol_token,
                    "new_password": "CarolNewPass456",
                    "confirm_password": "CarolNewPass456",
                },
            ).status_code,
            200,
        )

        # Confirm each account logs in strictly with its own new password
        self.assertEqual(
            self.client.post(
                "/api/auth/login",
                json={"email": "alice.test@gmail.com", "password": "AliceNewPass456"},
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.post(
                "/api/auth/login",
                json={"email": "bob.test@yahoo.com", "password": "BobNewPass456"},
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.post(
                "/api/auth/login",
                json={"email": "carol.test@outlook.com", "password": "CarolNewPass456"},
            ).status_code,
            200,
        )


if __name__ == "__main__":
    unittest.main()
