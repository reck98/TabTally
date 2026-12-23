"""Authentication, registration, email verification, OTP login, password reset,
session rotation, and account management routes.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Cookie, Depends, Header, Request, Response, status

from app.api.deps import get_current_user, get_database
from app.core.config import get_settings
from app.core.database import DatabaseClient
from app.core.exceptions import (
    BadRequestError,
    ConflictError,
    ForbiddenError,
    TooManyRequestsError,
    UnauthorizedError,
)
from app.schemas.auth import (
    AuthResponse,
    ChangePasswordRequest,
    DeleteAccountRequest,
    ForgotPasswordRequest,
    MessageResponse,
    PasswordLoginRequest,
    RegisterRequest,
    RequestOtpRequest,
    ResendVerificationRequest,
    ResetPasswordRequest,
    UpdateProfileRequest,
    UserPublic,
    VerifyEmailRequest,
    VerifyOtpRequest,
)
from app.security.crypto import (
    constant_time_equals,
    create_access_token,
    generate_opaque_token,
    generate_otp,
    hash_password,
    hash_secret_value,
    new_id,
    utcnow,
    utcnow_iso,
    validate_password_strength,
    validate_username,
    verify_password,
)
from app.security.rate_limit import client_ip, rate_limiter
from app.services.email_service import email_service

router = APIRouter(prefix="/api/v1", tags=["auth"])


def _user_public(row: dict) -> UserPublic:
    return UserPublic(
        id=row["id"],
        username=row["username"],
        email=row["email"],
        email_verified=bool(row["email_verified"]),
        created_at=row["created_at"],
    )


def _set_auth_cookies(response: Response, access_token: str, access_ttl: int, refresh_token: str) -> None:
    settings = get_settings()
    secure = settings.is_production
    samesite = settings.cookie_samesite
    domain = settings.cookie_domain or None

    response.set_cookie(
        key="tt_access",
        value=access_token,
        max_age=access_ttl,
        httponly=True,
        secure=secure,
        samesite=samesite,
        path="/",
        domain=domain,
    )
    response.set_cookie(
        key="tt_refresh",
        value=refresh_token,
        max_age=settings.refresh_token_expire_days * 86400,
        httponly=True,
        secure=secure,
        samesite=samesite,
        path="/api/v1/auth",
        domain=domain,
    )


def _clear_auth_cookies(response: Response) -> None:
    settings = get_settings()
    domain = settings.cookie_domain or None
    response.delete_cookie(key="tt_access", path="/", domain=domain)
    response.delete_cookie(key="tt_refresh", path="/api/v1/auth", domain=domain)


def _create_session_and_tokens(
    db: DatabaseClient,
    user: dict,
    response: Response,
    user_agent: Optional[str] = None,
) -> AuthResponse:
    settings = get_settings()
    session_id = new_id()
    refresh_raw = generate_opaque_token(32)
    refresh_hash = hash_secret_value(refresh_raw)
    now = utcnow()
    expires_at = (now + timedelta(days=settings.refresh_token_expire_days)).isoformat()

    db.execute(
        """
        INSERT INTO sessions (id, user_id, refresh_token_hash, user_agent, expires_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (session_id, user["id"], refresh_hash, (user_agent or "")[:250], expires_at, now.isoformat()),
    )
    access_token, ttl = create_access_token(user["id"], session_id)
    _set_auth_cookies(response, access_token, ttl, refresh_raw)
    return AuthResponse(
        user=_user_public(user),
        access_token=access_token,
        expires_in=ttl,
    )


def _issue_verification_code(db: DatabaseClient, email: str, purpose: str, expire_minutes: int) -> str:
    settings = get_settings()
    now = utcnow()
    # Check resend cooldown
    latest = db.fetchone(
        """
        SELECT created_at FROM verification_codes
        WHERE email = ? AND purpose = ?
        ORDER BY created_at DESC LIMIT 1
        """,
        (email.lower(), purpose),
    )
    if latest:
        created = datetime.fromisoformat(latest["created_at"])
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        elapsed = (now - created).total_seconds()
        if elapsed < settings.otp_resend_cooldown_seconds:
            wait = int(settings.otp_resend_cooldown_seconds - elapsed)
            raise TooManyRequestsError(f"Please wait {max(1, wait)} seconds before requesting another code.")

    # Invalidate previously issued unused codes for this email + purpose
    db.execute(
        """
        UPDATE verification_codes
        SET used_at = ?
        WHERE email = ? AND purpose = ? AND used_at IS NULL
        """,
        (now.isoformat(), email.lower(), purpose),
    )

    code = generate_otp(6)
    code_hash = hash_secret_value(code)
    expires_at = (now + timedelta(minutes=expire_minutes)).isoformat()
    db.execute(
        """
        INSERT INTO verification_codes (id, email, code_hash, purpose, expires_at, attempts, created_at)
        VALUES (?, ?, ?, ?, ?, 0, ?)
        """,
        (new_id(), email.lower(), code_hash, purpose, expires_at, now.isoformat()),
    )
    return code


def _verify_code_record(db: DatabaseClient, email: str, purpose: str, submitted_code: str) -> None:
    settings = get_settings()
    row = db.fetchone(
        """
        SELECT * FROM verification_codes
        WHERE email = ? AND purpose = ? AND used_at IS NULL
        ORDER BY created_at DESC LIMIT 1
        """,
        (email.lower(), purpose),
    )
    if not row:
        raise BadRequestError("Invalid or expired verification code.", code="invalid_code")

    exp = datetime.fromisoformat(row["expires_at"])
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp <= utcnow():
        db.execute("UPDATE verification_codes SET used_at = ? WHERE id = ?", (utcnow_iso(), row["id"]))
        raise BadRequestError("Verification code has expired. Please request a new one.", code="expired_code")

    attempts = int(row["attempts"] or 0)
    if attempts >= settings.otp_max_attempts:
        db.execute("UPDATE verification_codes SET used_at = ? WHERE id = ?", (utcnow_iso(), row["id"]))
        raise TooManyRequestsError("Too many incorrect attempts. Please request a new code.")

    expected_hash = row["code_hash"]
    submitted_hash = hash_secret_value(submitted_code.strip())
    if not constant_time_equals(expected_hash, submitted_hash):
        new_attempts = attempts + 1
        if new_attempts >= settings.otp_max_attempts:
            db.execute(
                "UPDATE verification_codes SET attempts = ?, used_at = ? WHERE id = ?",
                (new_attempts, utcnow_iso(), row["id"]),
            )
            raise TooManyRequestsError("Too many incorrect attempts. Please request a new code.")
        db.execute("UPDATE verification_codes SET attempts = ? WHERE id = ?", (new_attempts, row["id"]))
        remaining = settings.otp_max_attempts - new_attempts
        raise BadRequestError(f"Incorrect code. {remaining} attempts remaining.", code="invalid_code")

    # Mark code used (one-time use, replay prevention)
    db.execute("UPDATE verification_codes SET used_at = ? WHERE id = ?", (utcnow_iso(), row["id"]))


def _dev_code_if_allowed(code: str) -> Optional[str]:
    settings = get_settings()
    if settings.is_production or settings.app_env == "test":
        return None
    if not settings.email_provider_api_key:
        return code
    return None


@router.post("/auth/register", response_model=MessageResponse, status_code=status.HTTP_201_CREATED)
def register(
    body: RegisterRequest,
    request: Request,
    db: DatabaseClient = Depends(get_database),
):
    rate_limiter.check(f"register:{client_ip(request)}", max_requests=20, window_seconds=300)
    settings = get_settings()

    username = body.username.strip()
    email = body.email.strip().lower()

    username_err = validate_username(username)
    if username_err:
        raise BadRequestError(username_err, code="invalid_username")

    if body.password != body.confirm_password:
        raise BadRequestError("Passwords do not match.", code="password_mismatch")

    pw_err = validate_password_strength(body.password)
    if pw_err:
        raise BadRequestError(pw_err, code="weak_password")

    existing_username = db.fetchone("SELECT id FROM users WHERE username = ?", (username,))
    if existing_username:
        raise ConflictError("That username is already taken.", code="username_taken")

    existing_email = db.fetchone("SELECT id, email_verified FROM users WHERE email = ?", (email,))
    if existing_email:
        raise ConflictError("An account with this email already exists.", code="email_taken")

    now = utcnow_iso()
    user_id = new_id()
    pw_hash = hash_password(body.password)
    initial_verified = 0 if settings.require_email_verification else 1

    db.execute(
        """
        INSERT INTO users (id, username, email, password_hash, email_verified, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 1, ?, ?)
        """,
        (user_id, username, email, pw_hash, initial_verified, now, now),
    )

    if settings.require_email_verification:
        code = _issue_verification_code(db, email, "email_verification", settings.verification_code_expire_minutes)
        email_service.send_verification_code(email, code, settings.verification_code_expire_minutes)
        return MessageResponse(
            message="Registration started. Please enter the 6-digit verification code sent to your email.",
            requires_verification=True,
            dev_code=_dev_code_if_allowed(code),
        )

    return MessageResponse(message="Account created successfully.", requires_verification=False)


@router.post("/auth/verify-email", response_model=AuthResponse)
def verify_email(
    body: VerifyEmailRequest,
    request: Request,
    response: Response,
    user_agent: Optional[str] = Header(default=None),
    db: DatabaseClient = Depends(get_database),
):
    rate_limiter.check(f"verify_email:{client_ip(request)}", max_requests=30, window_seconds=300)
    email = body.email.strip().lower()
    _verify_code_record(db, email, "email_verification", body.code)

    user = db.fetchone("SELECT * FROM users WHERE email = ?", (email,))
    if not user:
        raise BadRequestError("Invalid verification request.", code="invalid_code")

    db.execute(
        "UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?",
        (utcnow_iso(), user["id"]),
    )
    user = dict(user)
    user["email_verified"] = 1
    return _create_session_and_tokens(db, user, response, user_agent)


@router.post("/auth/resend-verification", response_model=MessageResponse)
def resend_verification(
    body: ResendVerificationRequest,
    request: Request,
    db: DatabaseClient = Depends(get_database),
):
    rate_limiter.check(f"resend_ver:{client_ip(request)}", max_requests=10, window_seconds=300)
    settings = get_settings()
    email = body.email.strip().lower()

    user = db.fetchone("SELECT id, email_verified FROM users WHERE email = ?", (email,))
    dev_code = None
    if user and not user["email_verified"]:
        code = _issue_verification_code(db, email, "email_verification", settings.verification_code_expire_minutes)
        email_service.send_verification_code(email, code, settings.verification_code_expire_minutes)
        dev_code = _dev_code_if_allowed(code)

    # Generic message to prevent account enumeration
    return MessageResponse(
        message="If that email has a pending registration, a new verification code has been sent.",
        dev_code=dev_code,
    )


@router.post("/auth/login", response_model=AuthResponse)
def login_password(
    body: PasswordLoginRequest,
    request: Request,
    response: Response,
    user_agent: Optional[str] = Header(default=None),
    db: DatabaseClient = Depends(get_database),
):
    rate_limiter.check(f"login:{client_ip(request)}", max_requests=30, window_seconds=300)
    identifier = body.identifier.strip()

    if "@" in identifier:
        user = db.fetchone("SELECT * FROM users WHERE email = ?", (identifier.lower(),))
    else:
        user = db.fetchone("SELECT * FROM users WHERE username = ?", (identifier,))

    if not user or not verify_password(body.password, user["password_hash"]):
        raise UnauthorizedError("Invalid username/email or password.", code="invalid_credentials")

    if not user["is_active"]:
        raise ForbiddenError("This account has been deactivated.")

    if not user["email_verified"]:
        raise ForbiddenError("Please verify your email address before signing in.", code="email_unverified")

    return _create_session_and_tokens(db, dict(user), response, user_agent)


@router.post("/auth/request-otp", response_model=MessageResponse)
def request_otp(
    body: RequestOtpRequest,
    request: Request,
    db: DatabaseClient = Depends(get_database),
):
    rate_limiter.check(f"req_otp:{client_ip(request)}", max_requests=15, window_seconds=300)
    settings = get_settings()
    email = body.email.strip().lower()

    user = db.fetchone("SELECT id, email_verified, is_active FROM users WHERE email = ?", (email,))
    dev_code = None
    if user and user["is_active"] and user["email_verified"]:
        code = _issue_verification_code(db, email, "login_otp", settings.otp_expire_minutes)
        email_service.send_login_otp(email, code, settings.otp_expire_minutes)
        dev_code = _dev_code_if_allowed(code)

    return MessageResponse(
        message="If an account is verified with this email, a one-time sign-in code has been sent.",
        dev_code=dev_code,
    )


@router.post("/auth/verify-otp", response_model=AuthResponse)
def verify_otp(
    body: VerifyOtpRequest,
    request: Request,
    response: Response,
    user_agent: Optional[str] = Header(default=None),
    db: DatabaseClient = Depends(get_database),
):
    rate_limiter.check(f"verify_otp:{client_ip(request)}", max_requests=30, window_seconds=300)
    email = body.email.strip().lower()
    _verify_code_record(db, email, "login_otp", body.code)

    user = db.fetchone("SELECT * FROM users WHERE email = ?", (email,))
    if not user or not user["is_active"] or not user["email_verified"]:
        raise UnauthorizedError("Unable to sign in with this code.", code="invalid_credentials")

    return _create_session_and_tokens(db, dict(user), response, user_agent)


@router.post("/auth/refresh", response_model=AuthResponse)
def refresh_session(
    response: Response,
    tt_refresh: Optional[str] = Cookie(default=None),
    user_agent: Optional[str] = Header(default=None),
    db: DatabaseClient = Depends(get_database),
):
    if not tt_refresh:
        raise UnauthorizedError("Refresh token missing.", code="missing_refresh")

    token_hash = hash_secret_value(tt_refresh)
    session = db.fetchone("SELECT * FROM sessions WHERE refresh_token_hash = ?", (token_hash,))
    if not session or session.get("revoked_at"):
        raise UnauthorizedError("Refresh token is invalid or revoked.", code="invalid_refresh")

    exp = datetime.fromisoformat(session["expires_at"])
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp <= utcnow():
        db.execute("UPDATE sessions SET revoked_at = ? WHERE id = ?", (utcnow_iso(), session["id"]))
        raise UnauthorizedError("Session expired. Please sign in again.", code="session_expired")

    user = db.fetchone("SELECT * FROM users WHERE id = ?", (session["user_id"],))
    if not user or not user["is_active"] or not user["email_verified"]:
        raise UnauthorizedError("Account unavailable.")

    # Rotate refresh token (revoke old session and create new one)
    db.execute("UPDATE sessions SET revoked_at = ? WHERE id = ?", (utcnow_iso(), session["id"]))
    return _create_session_and_tokens(db, dict(user), response, user_agent)


@router.post("/auth/logout", response_model=MessageResponse)
def logout(
    response: Response,
    tt_refresh: Optional[str] = Cookie(default=None),
    authorization: Optional[str] = Header(default=None),
    tt_access: Optional[str] = Cookie(default=None),
    db: DatabaseClient = Depends(get_database),
):
    now = utcnow_iso()
    if tt_refresh:
        token_hash = hash_secret_value(tt_refresh)
        db.execute("UPDATE sessions SET revoked_at = ? WHERE refresh_token_hash = ?", (now, token_hash))

    # Also revoke session from access token if provided
    token = None
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
    elif tt_access:
        token = tt_access
    if token:
        try:
            from app.security.crypto import decode_access_token
            payload = decode_access_token(token)
            if payload.get("sid"):
                db.execute("UPDATE sessions SET revoked_at = ? WHERE id = ?", (now, payload["sid"]))
        except Exception:
            pass

    _clear_auth_cookies(response)
    return MessageResponse(message="Signed out successfully.")


@router.post("/auth/forgot-password", response_model=MessageResponse)
def forgot_password(
    body: ForgotPasswordRequest,
    request: Request,
    db: DatabaseClient = Depends(get_database),
):
    rate_limiter.check(f"forgot:{client_ip(request)}", max_requests=10, window_seconds=300)
    settings = get_settings()
    email = body.email.strip().lower()

    user = db.fetchone("SELECT id, email, is_active FROM users WHERE email = ?", (email,))
    dev_code = None
    if user and user["is_active"]:
        now = utcnow()
        # Invalidate old reset tokens
        db.execute(
            "UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL",
            (now.isoformat(), user["id"]),
        )
        code = generate_otp(6)
        token_hash = hash_secret_value(code)
        expires_at = (now + timedelta(minutes=settings.password_reset_expire_minutes)).isoformat()
        db.execute(
            """
            INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (new_id(), user["id"], token_hash, expires_at, now.isoformat()),
        )
        email_service.send_password_reset(email, code, settings.password_reset_expire_minutes)
        dev_code = _dev_code_if_allowed(code)

    return MessageResponse(
        message="If an account matches that email, a password reset code has been sent.",
        dev_code=dev_code,
    )


@router.post("/auth/reset-password", response_model=MessageResponse)
def reset_password(
    body: ResetPasswordRequest,
    request: Request,
    db: DatabaseClient = Depends(get_database),
):
    rate_limiter.check(f"reset_pw:{client_ip(request)}", max_requests=15, window_seconds=300)
    if body.new_password != body.confirm_password:
        raise BadRequestError("Passwords do not match.", code="password_mismatch")
    pw_err = validate_password_strength(body.new_password)
    if pw_err:
        raise BadRequestError(pw_err, code="weak_password")

    email = body.email.strip().lower()
    user = db.fetchone("SELECT id FROM users WHERE email = ?", (email,))
    if not user:
        raise BadRequestError("Invalid or expired reset code.", code="invalid_code")

    token_hash = hash_secret_value(body.code.strip())
    record = db.fetchone(
        """
        SELECT * FROM password_reset_tokens
        WHERE user_id = ? AND token_hash = ? AND used_at IS NULL
        ORDER BY created_at DESC LIMIT 1
        """,
        (user["id"], token_hash),
    )
    if not record:
        raise BadRequestError("Invalid or expired reset code.", code="invalid_code")

    exp = datetime.fromisoformat(record["expires_at"])
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp <= utcnow():
        db.execute("UPDATE password_reset_tokens SET used_at = ? WHERE id = ?", (utcnow_iso(), record["id"]))
        raise BadRequestError("Reset code has expired. Please request a new one.", code="expired_code")

    now = utcnow_iso()
    db.execute("UPDATE password_reset_tokens SET used_at = ? WHERE id = ?", (now, record["id"]))
    db.execute(
        "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
        (hash_password(body.new_password), now, user["id"]),
    )
    # Revoke all existing sessions on password reset
    db.execute("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", (now, user["id"]))
    return MessageResponse(message="Password updated successfully. Please sign in with your new password.")


@router.get("/users/me", response_model=UserPublic)
def get_me(user: dict = Depends(get_current_user)):
    return _user_public(user)


@router.patch("/users/me", response_model=UserPublic)
def update_me(
    body: UpdateProfileRequest,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    now = utcnow_iso()
    new_username = user["username"]
    new_email = user["email"]
    email_verified = user["email_verified"]

    if body.username is not None and body.username.strip() != user["username"]:
        candidate = body.username.strip()
        err = validate_username(candidate)
        if err:
            raise BadRequestError(err, code="invalid_username")
        exists = db.fetchone("SELECT id FROM users WHERE username = ? AND id != ?", (candidate, user["id"]))
        if exists:
            raise ConflictError("That username is already taken.", code="username_taken")
        new_username = candidate

    if body.email is not None and body.email.strip().lower() != user["email"].lower():
        candidate_email = body.email.strip().lower()
        exists = db.fetchone("SELECT id FROM users WHERE email = ? AND id != ?", (candidate_email, user["id"]))
        if exists:
            raise ConflictError("That email is already registered.", code="email_taken")
        new_email = candidate_email
        settings = get_settings()
        if settings.require_email_verification:
            email_verified = 0
            code = _issue_verification_code(db, candidate_email, "email_verification", settings.verification_code_expire_minutes)
            email_service.send_verification_code(candidate_email, code, settings.verification_code_expire_minutes)

    db.execute(
        "UPDATE users SET username = ?, email = ?, email_verified = ?, updated_at = ? WHERE id = ?",
        (new_username, new_email, int(email_verified), now, user["id"]),
    )
    updated = db.fetchone(
        "SELECT id, username, email, email_verified, created_at FROM users WHERE id = ?",
        (user["id"],),
    )
    return _user_public(dict(updated))


@router.post("/users/change-password", response_model=MessageResponse)
def change_password(
    body: ChangePasswordRequest,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    if body.new_password != body.confirm_password:
        raise BadRequestError("Passwords do not match.", code="password_mismatch")
    pw_err = validate_password_strength(body.new_password)
    if pw_err:
        raise BadRequestError(pw_err, code="weak_password")

    row = db.fetchone("SELECT password_hash FROM users WHERE id = ?", (user["id"],))
    if not row or not verify_password(body.current_password, row["password_hash"]):
        raise UnauthorizedError("Current password is incorrect.", code="invalid_password")

    now = utcnow_iso()
    db.execute(
        "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
        (hash_password(body.new_password), now, user["id"]),
    )
    # Revoke other sessions while keeping current session active
    db.execute(
        "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL",
        (now, user["id"], user["session_id"]),
    )
    return MessageResponse(message="Password changed successfully.")


@router.delete("/users/me", response_model=MessageResponse)
def delete_account(
    body: DeleteAccountRequest,
    response: Response,
    user: dict = Depends(get_current_user),
    db: DatabaseClient = Depends(get_database),
):
    if body.confirmation != "DELETE":
        raise BadRequestError("Please type DELETE to confirm account deletion.")
    if body.password:
        row = db.fetchone("SELECT password_hash FROM users WHERE id = ?", (user["id"],))
        if not row or not verify_password(body.password, row["password_hash"]):
            raise UnauthorizedError("Incorrect password.")

    db.execute("DELETE FROM users WHERE id = ?", (user["id"],))
    _clear_auth_cookies(response)
    return MessageResponse(message="Account deleted permanently.")
