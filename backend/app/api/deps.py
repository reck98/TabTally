"""FastAPI authentication and authorization dependencies."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

import jwt
from fastapi import Cookie, Depends, Header

from app.core.database import DatabaseClient, get_db
from app.core.exceptions import ForbiddenError, NotFoundError, UnauthorizedError
from app.security.crypto import decode_access_token


def get_database() -> DatabaseClient:
    return get_db()


def _extract_bearer(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    parts = authorization.split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return None


def get_current_user(
    authorization: Optional[str] = Header(default=None),
    tt_access: Optional[str] = Cookie(default=None),
    db: DatabaseClient = Depends(get_database),
) -> dict:
    token = _extract_bearer(authorization) or tt_access
    if not token:
        raise UnauthorizedError("Authentication required.")

    try:
        payload = decode_access_token(token)
    except jwt.ExpiredSignatureError:
        raise UnauthorizedError("Session expired. Please sign in again.", code="token_expired")
    except jwt.PyJWTError:
        raise UnauthorizedError("Invalid authentication token.", code="invalid_token")

    if payload.get("type") != "access":
        raise UnauthorizedError("Invalid token type.", code="invalid_token")

    user_id = payload.get("sub")
    session_id = payload.get("sid")
    if not user_id or not session_id:
        raise UnauthorizedError("Invalid token payload.", code="invalid_token")

    # Verify active server-side session (supports instant revocation on logout/password change)
    session = db.fetchone(
        "SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE id = ? AND user_id = ?",
        (session_id, user_id),
    )
    if not session or session.get("revoked_at"):
        raise UnauthorizedError("Session has been revoked. Please sign in again.", code="session_revoked")

    exp = datetime.fromisoformat(session["expires_at"])
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp <= datetime.now(timezone.utc):
        raise UnauthorizedError("Session expired. Please sign in again.", code="session_expired")

    user = db.fetchone(
        "SELECT id, username, email, email_verified, is_active, created_at FROM users WHERE id = ?",
        (user_id,),
    )
    if not user or not user.get("is_active"):
        raise UnauthorizedError("Account is inactive or not found.")

    if not user.get("email_verified"):
        raise ForbiddenError("Please verify your email address to access this resource.")

    result = dict(user)
    result["session_id"] = session_id
    return result


def get_owned_outing(outing_id: str, user: dict, db: DatabaseClient) -> dict:
    outing = db.fetchone("SELECT * FROM outings WHERE id = ?", (outing_id,))
    if not outing:
        raise NotFoundError("Outing not found.")
    if outing["owner_id"] != user["id"]:
        raise ForbiddenError("You do not have permission to access this outing.")
    return dict(outing)
