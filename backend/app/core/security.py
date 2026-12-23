from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import os
import secrets
import time
import uuid
from datetime import datetime, timezone
from typing import Any

from dotenv import load_dotenv
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.user import RevokedToken, User

load_dotenv()

SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 64
DEFAULT_EXPIRE_MINUTES = 1440

bearer_scheme = HTTPBearer(auto_error=False)


class JWTConfigurationError(Exception):
    pass


class TokenValidationError(Exception):
    pass


class TokenExpiredError(TokenValidationError):
    pass


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(encoded + padding)


def _get_jwt_secret() -> str:
    secret = os.getenv("JWT_SECRET_KEY", "").strip()
    if len(secret) < 16:
        raise JWTConfigurationError(
            "Authentication service is not configured. Set JWT_SECRET_KEY in backend/.env."
        )
    return secret


def get_access_token_ttl_seconds() -> int:
    raw = os.getenv("JWT_EXPIRE_MINUTES", str(DEFAULT_EXPIRE_MINUTES)).strip()
    try:
        minutes = int(raw)
    except ValueError:
        minutes = DEFAULT_EXPIRE_MINUTES
    return max(1, minutes) * 60


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=SCRYPT_DKLEN,
    )
    return (
        f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}$"
        f"{_b64url_encode(salt)}${_b64url_encode(derived)}"
    )


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algorithm, n_str, r_str, p_str, salt_b64, digest_b64 = stored_hash.split("$")
        if algorithm != "scrypt":
            return False
        salt = _b64url_decode(salt_b64)
        expected = _b64url_decode(digest_b64)
        candidate = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=int(n_str),
            r=int(r_str),
            p=int(p_str),
            dklen=len(expected),
        )
        return hmac.compare_digest(candidate, expected)
    except (ValueError, TypeError, binascii.Error):
        return False


def create_access_token(
    *,
    user_id: str,
    email: str,
    expires_delta_seconds: int | None = None,
) -> tuple[str, int]:
    secret = _get_jwt_secret()
    now_ms = time.time_ns() // 1_000_000
    now = now_ms // 1000
    ttl = (
        expires_delta_seconds
        if expires_delta_seconds is not None
        else get_access_token_ttl_seconds()
    )
    exp = now + ttl
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": user_id,
        "email": email,
        "type": "access",
        "jti": str(uuid.uuid4()),
        "iat": now,
        "iat_ms": now_ms,
        "exp": exp,
    }
    signing_input = (
        f"{_b64url_encode(json.dumps(header, separators=(',', ':')).encode('utf-8'))}."
        f"{_b64url_encode(json.dumps(payload, separators=(',', ':')).encode('utf-8'))}"
    )
    signature = hmac.new(
        secret.encode("utf-8"),
        signing_input.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{signing_input}.{_b64url_encode(signature)}", ttl


def decode_access_token(token: str) -> dict[str, Any]:
    secret = _get_jwt_secret()
    parts = token.split(".")
    if len(parts) != 3:
        raise TokenValidationError("Invalid authentication token.")

    header_b64, payload_b64, sig_b64 = parts
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    expected_sig = hmac.new(
        secret.encode("utf-8"),
        signing_input,
        hashlib.sha256,
    ).digest()
    try:
        actual_sig = _b64url_decode(sig_b64)
        header = json.loads(_b64url_decode(header_b64).decode("utf-8"))
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except (ValueError, UnicodeDecodeError, json.JSONDecodeError, binascii.Error) as error:
        raise TokenValidationError("Invalid authentication token.") from error

    if not hmac.compare_digest(actual_sig, expected_sig):
        raise TokenValidationError("Invalid authentication token.")
    if not isinstance(header, dict) or header.get("alg") != "HS256":
        raise TokenValidationError("Invalid authentication token.")
    if not isinstance(payload, dict) or payload.get("type") != "access":
        raise TokenValidationError("Invalid authentication token.")

    exp = payload.get("exp")
    if not isinstance(exp, int):
        raise TokenValidationError("Invalid authentication token.")
    if int(time.time()) >= exp:
        raise TokenExpiredError("Session expired. Please sign in again.")

    if not isinstance(payload.get("sub"), str) or not payload["sub"].strip():
        raise TokenValidationError("Invalid authentication token.")

    return payload


def authenticate_bearer_credentials(
    credentials: HTTPAuthorizationCredentials | None,
    db: Session,
) -> tuple[User, dict[str, Any]]:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        payload = decode_access_token(credentials.credentials)
    except JWTConfigurationError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(error),
        ) from error
    except TokenExpiredError as error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(error),
            headers={"WWW-Authenticate": "Bearer"},
        ) from error
    except TokenValidationError as error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(error),
            headers={"WWW-Authenticate": "Bearer"},
        ) from error

    jti = payload.get("jti")
    if isinstance(jti, str) and jti:
        revoked = db.query(RevokedToken.jti).filter(RevokedToken.jti == jti).first()
        if revoked is not None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session has been signed out. Please sign in again.",
                headers={"WWW-Authenticate": "Bearer"},
            )

    user = db.query(User).filter(User.id == payload["sub"]).first()
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or inactive user session.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if user.tokens_valid_after is not None:
        cutoff_dt = (
            user.tokens_valid_after.replace(tzinfo=timezone.utc)
            if user.tokens_valid_after.tzinfo is None
            else user.tokens_valid_after.astimezone(timezone.utc)
        )
        cutoff_ms = int(cutoff_dt.timestamp() * 1000)
        iat_ms = payload.get("iat_ms")
        if not isinstance(iat_ms, int):
            iat = payload.get("iat")
            iat_ms = int(iat) * 1000 if isinstance(iat, int) else 0
        if iat_ms <= cutoff_ms:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session has been invalidated after password reset. Please sign in again.",
                headers={"WWW-Authenticate": "Bearer"},
            )

    return user, payload


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    user, _ = authenticate_bearer_credentials(credentials, db)
    return user


def get_current_session(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> tuple[User, dict[str, Any]]:
    return authenticate_bearer_credentials(credentials, db)


def token_expiry_datetime(payload: dict[str, Any]) -> datetime:
    exp = payload.get("exp")
    if isinstance(exp, int):
        return datetime.fromtimestamp(exp, tz=timezone.utc)
    return datetime.now(timezone.utc)
