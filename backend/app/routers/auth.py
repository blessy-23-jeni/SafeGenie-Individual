import hashlib
import logging
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.rate_limit import get_rate_limit_settings, rate_limiter
from app.core.security import (
    JWTConfigurationError,
    create_access_token,
    get_current_session,
    get_current_user,
    hash_password,
    token_expiry_datetime,
    verify_password,
)
from app.database.connection import get_db
from app.models.user import PasswordResetToken, RevokedToken, User
from app.schemas.auth import (
    AuthTokenResponse,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    LoginRequest,
    LogoutResponse,
    RegisterRequest,
    ResetPasswordRequest,
    ResetPasswordResponse,
    UserResponse,
)
from app.services.email import (
    build_password_reset_link,
    is_sandbox_smtp,
    is_smtp_configured,
    send_password_reset_email,
)

logger = logging.getLogger(__name__)
if not logger.handlers and not logging.getLogger().handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(levelname)s [%(name)s] %(message)s"))
    logger.addHandler(_handler)
    logger.setLevel(logging.INFO)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _issue_auth_response(user: User) -> AuthTokenResponse:
    try:
        token, expires_in = create_access_token(
            user_id=user.id,
            email=user.email,
        )
    except JWTConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(error),
        ) from error
    return AuthTokenResponse(
        access_token=token,
        token_type="bearer",
        expires_in=expires_in,
        user=UserResponse.model_validate(user),
    )


@router.post("/register", response_model=AuthTokenResponse, status_code=201)
def register_user(
    request: RegisterRequest,
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    existing = (
        db.query(User.id)
        .filter(func.lower(User.email) == request.email)
        .first()
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        )

    user = User(
        full_name=request.full_name,
        email=request.email,
        password_hash=hash_password(request.password),
        is_active=True,
    )
    db.add(user)
    try:
        db.commit()
        db.refresh(user)
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        ) from error

    return _issue_auth_response(user)


@router.post("/login", response_model=AuthTokenResponse)
def login_user(
    request: LoginRequest,
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    user = (
        db.query(User)
        .filter(func.lower(User.email) == request.email)
        .first()
    )
    if user is None or not verify_password(request.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email address or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is inactive.",
        )
    return _issue_auth_response(user)


@router.get("/me", response_model=UserResponse)
def read_current_user(
    current_user: User = Depends(get_current_user),
) -> UserResponse:
    return UserResponse.model_validate(current_user)


@router.post("/logout", response_model=LogoutResponse)
def logout_user(
    session: tuple[User, dict[str, Any]] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> LogoutResponse:
    current_user, payload = session
    jti = payload.get("jti")
    if isinstance(jti, str) and jti:
        existing = db.query(RevokedToken.jti).filter(RevokedToken.jti == jti).first()
        if existing is None:
            db.add(
                RevokedToken(
                    jti=jti,
                    user_id=current_user.id,
                    expires_at=token_expiry_datetime(payload),
                )
            )
            db.commit()
    return LogoutResponse(message="Signed out successfully.")


def _client_ip(http_request: Request) -> str:
    forwarded = http_request.headers.get("x-forwarded-for", "").strip()
    if forwarded:
        return forwarded.split(",")[0].strip() or "unknown"
    if http_request.client and http_request.client.host:
        return http_request.client.host
    return "unknown"


def _reset_expiry_minutes() -> int:
    try:
        return max(1, int(os.getenv("PASSWORD_RESET_EXPIRE_MINUTES", "15").strip()))
    except ValueError:
        return 15


def _hash_reset_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


@router.post("/forgot-password", response_model=ForgotPasswordResponse)
def forgot_password(
    payload: ForgotPasswordRequest,
    http_request: Request,
    db: Session = Depends(get_db),
) -> ForgotPasswordResponse:
    max_attempts, window_seconds = get_rate_limit_settings(
        "FORGOT_PASSWORD_RATE_LIMIT_MAX",
        "FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS",
        default_max=5,
        default_window_seconds=900,
    )
    client_ip = _client_ip(http_request)
    for limit_key in (
        f"forgot:ip:{client_ip}",
        f"forgot:email:{payload.email}",
    ):
        allowed, retry_after = rate_limiter.check_and_record(
            limit_key,
            max_requests=max_attempts,
            window_seconds=window_seconds,
        )
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many password reset requests. Please try again later.",
                headers={"Retry-After": str(retry_after)},
            )

    if not is_smtp_configured():
        logger.warning("Forgot password requested while SMTP email delivery is unconfigured.")
        return ForgotPasswordResponse(
            message=(
                "Your request was received, but password reset emails require SMTP "
                "email configuration on the server. Contact your administrator."
            ),
            email_configured=False,
            sandbox_mode=False,
        )

    sandbox_mode = is_sandbox_smtp()
    user = (
        db.query(User)
        .filter(func.lower(User.email) == payload.email)
        .first()
    )
    if user is None or not user.is_active:
        logger.info(
            "Forgot password requested for unregistered or inactive email domain=%s (no email dispatched).",
            payload.email.rsplit("@", 1)[-1] if "@" in payload.email else "unknown",
        )
    else:
        now = datetime.now(timezone.utc)
        expires_minutes = _reset_expiry_minutes()
        raw_token = secrets.token_urlsafe(32)
        token_hash = _hash_reset_token(raw_token)

        db.query(PasswordResetToken).filter(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
        ).update({PasswordResetToken.used_at: now}, synchronize_session=False)

        reset_record = PasswordResetToken(
            user_id=user.id,
            token_hash=token_hash,
            expires_at=now + timedelta(minutes=expires_minutes),
        )
        db.add(reset_record)
        try:
            db.flush()
        except SQLAlchemyError as error:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Unable to process password reset request.",
            ) from error

        delivery = send_password_reset_email(
            to_email=user.email,
            full_name=user.full_name,
            reset_link=build_password_reset_link(raw_token),
            expires_minutes=expires_minutes,
        )
        if not delivery.sent:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    "Unable to deliver password reset email at this time. "
                    "Please verify SMTP email settings or try again later."
                ),
            )

        try:
            db.commit()
        except SQLAlchemyError as error:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Unable to save password reset request.",
            ) from error

    if sandbox_mode:
        return ForgotPasswordResponse(
            message=(
                "Test SMTP sandbox mode is active (messages are captured in the "
                "test SMTP inbox only and are not forwarded to real external email "
                "accounts). Configure real SMTP credentials in backend/.env for live inbox delivery."
            ),
            email_configured=True,
            sandbox_mode=True,
        )

    return ForgotPasswordResponse(
        message=(
            "If an account with that email address exists, password reset "
            "instructions have been sent."
        ),
        email_configured=True,
        sandbox_mode=False,
    )


@router.post("/reset-password", response_model=ResetPasswordResponse)
def reset_password(
    payload: ResetPasswordRequest,
    http_request: Request,
    db: Session = Depends(get_db),
) -> ResetPasswordResponse:
    max_attempts, window_seconds = get_rate_limit_settings(
        "RESET_PASSWORD_RATE_LIMIT_MAX",
        "RESET_PASSWORD_RATE_LIMIT_WINDOW_SECONDS",
        default_max=10,
        default_window_seconds=900,
    )
    client_ip = _client_ip(http_request)
    allowed, retry_after = rate_limiter.check_and_record(
        f"reset:ip:{client_ip}",
        max_requests=max_attempts,
        window_seconds=window_seconds,
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many password reset attempts. Please try again later.",
            headers={"Retry-After": str(retry_after)},
        )

    token_hash = _hash_reset_token(payload.token)
    reset_record = (
        db.query(PasswordResetToken)
        .filter(PasswordResetToken.token_hash == token_hash)
        .first()
    )
    if reset_record is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This password reset link is invalid or has expired.",
        )

    now = datetime.now(timezone.utc)
    if reset_record.used_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This password reset link has already been used.",
        )
    if _as_utc(reset_record.expires_at) <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This password reset link has expired. Please request a new one.",
        )

    user = db.query(User).filter(User.id == reset_record.user_id).first()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This password reset link is invalid or has expired.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is inactive.",
        )

    user.password_hash = hash_password(payload.new_password)
    user.tokens_valid_after = now
    reset_record.used_at = now
    db.query(PasswordResetToken).filter(
        PasswordResetToken.user_id == user.id,
        PasswordResetToken.used_at.is_(None),
    ).update({PasswordResetToken.used_at: now}, synchronize_session=False)

    try:
        db.commit()
    except SQLAlchemyError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to update password right now.",
        ) from error

    return ResetPasswordResponse(
        message="Your password has been reset successfully. Please sign in with your new password."
    )
