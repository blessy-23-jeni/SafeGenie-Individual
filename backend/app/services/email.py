from __future__ import annotations

import html
import logging
import os
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid
from pathlib import Path
from urllib.parse import quote

from dotenv import load_dotenv

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"
_LAST_ENV_MTIME: int | None = None


def _refresh_env_from_file() -> None:
    """Load/reload backend/.env when missing or modified on disk without clobbering test mocks."""
    global _LAST_ENV_MTIME
    try:
        current_mtime = ENV_FILE.stat().st_mtime_ns if ENV_FILE.exists() else None
    except OSError:
        current_mtime = None

    if current_mtime is None:
        return
    if _LAST_ENV_MTIME is None or current_mtime != _LAST_ENV_MTIME:
        load_dotenv(ENV_FILE, override=True)
        _LAST_ENV_MTIME = current_mtime


_refresh_env_from_file()

logger = logging.getLogger(__name__)
if not logger.handlers and not logging.getLogger().handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(levelname)s [%(name)s] %(message)s"))
    logger.addHandler(_handler)
    logger.setLevel(logging.INFO)

_PLACEHOLDER_HOSTS = {"smtp.example.com", "your-smtp-host"}
_PLACEHOLDER_EMAILS = {
    "no-reply@example.com",
    "smtp_user@example.com",
    "your-email@gmail.com",
}
_SANDBOX_SMTP_HOSTS = {
    "smtp.ethereal.email",
    "sandbox.smtp.mailtrap.io",
    "smtp.mailtrap.io",
    "localhost",
    "127.0.0.1",
}


def _is_placeholder_value(value: str) -> bool:
    normalized = value.strip().casefold()
    if not normalized:
        return True
    if normalized.startswith("replace_with_"):
        return True
    if normalized.startswith(
        (
            "your_email",
            "your-email",
            "your_gmail",
            "your-gmail",
            "your_app_password",
            "your-app-password",
            "your-smtp-",
            "your_smtp_",
        )
    ):
        return True
    if normalized.startswith("<") and normalized.endswith(">"):
        return True
    return False


@dataclass(frozen=True)
class EmailDeliveryResult:
    configured: bool
    sent: bool
    detail: str
    sandbox: bool = False


def _parse_bool(raw: str | None, default: bool) -> bool:
    if raw is None or not raw.strip():
        return default
    return raw.strip().casefold() in {"1", "true", "yes", "on"}


def _smtp_settings() -> dict[str, object]:
    _refresh_env_from_file()
    host = os.getenv("SMTP_HOST", "").strip()
    username = os.getenv("SMTP_USERNAME", "").strip()
    password = os.getenv("SMTP_PASSWORD", "").strip()
    if host.casefold() == "smtp.gmail.com" and len(password.replace(" ", "")) == 16:
        password = password.replace(" ", "")
    raw_from_email = os.getenv("SMTP_FROM_EMAIL", "").strip()
    from_email = (
        raw_from_email
        if raw_from_email and not _is_placeholder_value(raw_from_email)
        else username
    )
    from_name = os.getenv("SMTP_FROM_NAME", "SalesGenie AI").strip() or "SalesGenie AI"
    use_ssl = _parse_bool(os.getenv("SMTP_USE_SSL"), False)
    default_port = 465 if use_ssl else 587
    try:
        port = int(os.getenv("SMTP_PORT", str(default_port)).strip() or default_port)
    except ValueError:
        port = default_port
    try:
        timeout = max(3, int(os.getenv("SMTP_TIMEOUT_SECONDS", "15").strip() or "15"))
    except ValueError:
        timeout = 15
    use_tls = _parse_bool(os.getenv("SMTP_USE_TLS"), not use_ssl)
    return {
        "host": host,
        "port": port,
        "username": username,
        "password": password,
        "from_email": from_email,
        "from_name": from_name,
        "use_tls": use_tls,
        "use_ssl": use_ssl,
        "timeout": timeout,
    }


def is_smtp_configured() -> bool:
    cfg = _smtp_settings()
    host = str(cfg["host"])
    from_email = str(cfg["from_email"])
    username = str(cfg["username"])
    password = str(cfg["password"])
    if _is_placeholder_value(host) or _is_placeholder_value(from_email):
        return False
    if host.casefold() in _PLACEHOLDER_HOSTS:
        return False
    if from_email.casefold() in _PLACEHOLDER_EMAILS:
        return False
    if _is_placeholder_value(username) or _is_placeholder_value(password):
        return False
    if bool(username) != bool(password):
        return False
    if host.casefold() == "smtp.gmail.com" and "@" not in username:
        return False
    return True


def is_sandbox_smtp() -> bool:
    if not is_smtp_configured():
        return False
    host = str(_smtp_settings()["host"]).casefold()
    return host in _SANDBOX_SMTP_HOSTS


def _recipient_domain(address: str) -> str:
    if "@" not in address:
        return "unknown"
    return address.rsplit("@", 1)[-1].strip().lower() or "unknown"


def build_password_reset_link(raw_token: str) -> str:
    _refresh_env_from_file()
    base_url = (
        os.getenv("FRONTEND_APP_URL", "http://localhost:5173").strip().rstrip("/")
    )
    return f"{base_url}/#reset-password?token={quote(raw_token, safe='')}"


def send_transactional_email(
    *,
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str | None = None,
    email_type: str = "transactional",
    reply_to: str | None = None,
) -> EmailDeliveryResult:
    """Send an email through the single centralized SMTP sender configured in backend/.env."""
    if not is_smtp_configured():
        return EmailDeliveryResult(
            configured=False,
            sent=False,
            detail="SMTP email delivery is not configured.",
        )

    cfg = _smtp_settings()
    host = str(cfg["host"])
    port = int(cfg["port"])  # type: ignore[arg-type]
    username = str(cfg["username"])
    password = str(cfg["password"])
    from_email = str(cfg["from_email"])
    from_name = str(cfg["from_name"])
    use_tls = bool(cfg["use_tls"])
    use_ssl = bool(cfg["use_ssl"])
    timeout = int(cfg["timeout"])  # type: ignore[arg-type]

    recipient = to_email.strip()
    sandbox = is_sandbox_smtp()
    recipient_domain = _recipient_domain(recipient)
    sender_domain = _recipient_domain(from_email)

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = formataddr((from_name, from_email))
    msg["To"] = recipient
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(
        domain=sender_domain if sender_domain != "unknown" else None
    )
    if reply_to and reply_to.strip():
        msg["Reply-To"] = reply_to.strip()
    msg.set_content(text_body)
    if html_body:
        msg.add_alternative(html_body, subtype="html")

    ssl_context = ssl.create_default_context()

    try:
        if use_ssl:
            with smtplib.SMTP_SSL(host, port, timeout=timeout, context=ssl_context) as server:
                if username and password:
                    server.login(username, password)
                refused = server.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=timeout) as server:
                server.ehlo()
                if use_tls:
                    server.starttls(context=ssl_context)
                    server.ehlo()
                if username and password:
                    server.login(username, password)
                refused = server.send_message(msg)
        if isinstance(refused, dict) and refused:
            raise smtplib.SMTPRecipientsRefused(refused)
    except smtplib.SMTPAuthenticationError as exc:
        logger.warning(
            "Transactional email (%s) SMTP authentication failed (code=%s) host=%s port=%s tls=%s ssl=%s.",
            email_type,
            exc.smtp_code,
            host,
            port,
            use_tls,
            use_ssl,
        )
        return EmailDeliveryResult(
            configured=True,
            sent=False,
            sandbox=sandbox,
            detail="SMTP authentication failed for email delivery.",
        )
    except (smtplib.SMTPException, OSError, ValueError) as exc:
        logger.warning(
            "Transactional email (%s) delivery failed (%s) host=%s port=%s tls=%s ssl=%s recipient_domain=%s.",
            email_type,
            type(exc).__name__,
            host,
            port,
            use_tls,
            use_ssl,
            recipient_domain,
        )
        return EmailDeliveryResult(
            configured=True,
            sent=False,
            sandbox=sandbox,
            detail="Unable to deliver email via configured SMTP server.",
        )

    if sandbox:
        logger.warning(
            "Transactional email (%s) captured by sandbox SMTP host=%s port=%s tls=%s ssl=%s recipient_domain=%s (not delivered to real external inbox).",
            email_type,
            host,
            port,
            use_tls,
            use_ssl,
            recipient_domain,
        )
    else:
        logger.info(
            "Transactional email (%s) accepted by SMTP host=%s port=%s tls=%s ssl=%s recipient_domain=%s.",
            email_type,
            host,
            port,
            use_tls,
            use_ssl,
            recipient_domain,
        )

    return EmailDeliveryResult(
        configured=True,
        sent=True,
        sandbox=sandbox,
        detail="Email sent.",
    )


def send_password_reset_email(
    *,
    to_email: str,
    full_name: str,
    reset_link: str,
    expires_minutes: int,
) -> EmailDeliveryResult:
    """Render and dispatch a password reset email via the centralized SMTP sender."""
    first_name = full_name.strip().split()[0] if full_name.strip() else "there"
    safe_first_name = html.escape(first_name)
    safe_link = html.escape(reset_link, quote=True)

    text_body = (
        f"Hi {first_name},\n\n"
        "We received a request to reset your SalesGenie AI account password.\n"
        f"Use the link below within {expires_minutes} minutes to choose a new password:\n\n"
        f"{reset_link}\n\n"
        "This link can only be used once. If you did not request a password reset, "
        "you can safely ignore this email — your password will remain unchanged.\n\n"
        "— SalesGenie AI Security"
    )
    html_body = (
        "<!doctype html><html><body style=\"margin:0;padding:24px;background:#F8F4E9;"
        "font-family:Segoe UI,Arial,sans-serif;color:#2B1D2B;\">"
        "<div style=\"max-width:560px;margin:0 auto;background:#FFFCF7;"
        "border:1px solid #E9DCD5;border-radius:16px;padding:32px;\">"
        "<p style=\"margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:.08em;"
        "text-transform:uppercase;color:#935073;\">SalesGenie AI Security</p>"
        "<h2 style=\"margin:0 0 16px;font-size:22px;color:#502D55;\">"
        "Reset your password</h2>"
        f"<p style=\"margin:0 0 14px;font-size:14px;line-height:1.6;\">Hi {safe_first_name},</p>"
        "<p style=\"margin:0 0 18px;font-size:14px;line-height:1.6;\">"
        "We received a request to reset your SalesGenie AI account password. "
        f"This single-use link expires in <strong>{expires_minutes} minutes</strong>.</p>"
        f"<p style=\"margin:24px 0;\"><a href=\"{safe_link}\" "
        "style=\"display:inline-block;background:#502D55;color:#FFFCF7;"
        "text-decoration:none;padding:12px 22px;border-radius:999px;"
        "font-size:14px;font-weight:600;\">Reset Password</a></p>"
        "<p style=\"margin:0 0 8px;font-size:12px;color:#765F76;\">"
        "If the button does not work, copy and paste this link into your browser:</p>"
        f"<p style=\"margin:0 0 18px;font-size:12px;word-break:break-all;\">"
        f"<a href=\"{safe_link}\" style=\"color:#935073;\">{safe_link}</a></p>"
        "<p style=\"margin:0;font-size:12px;line-height:1.5;color:#765F76;\">"
        "If you did not request a password reset, you can safely ignore this email.</p>"
        "</div></body></html>"
    )

    return send_transactional_email(
        to_email=to_email,
        subject="Reset your SalesGenie AI password",
        text_body=text_body,
        html_body=html_body,
        email_type="password_reset",
    )
