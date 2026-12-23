from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

os.environ["APP_ENV"] = "test"
os.environ["TURSO_DATABASE_URL"] = ""
os.environ["SECRET_KEY"] = "test-secret-key-at-least-32-characters-long"
os.environ["ACCESS_TOKEN_SECRET"] = "test-access-secret-at-least-32-characters-long"
os.environ["EMAIL_PROVIDER"] = "dev"
os.environ["OTP_RESEND_COOLDOWN_SECONDS"] = "0"

from app.core.config import get_settings
from app.core.database import DatabaseClient, set_db
from app.core.migrations import run_migrations
from app.main import create_app
from app.security.rate_limit import rate_limiter
from app.services.email_service import email_service


@pytest.fixture()
def client():
    get_settings.cache_clear()
    settings = get_settings()
    settings.dev_sqlite_path = ":memory:"
    db = DatabaseClient(settings)
    run_migrations(db)
    set_db(db)
    rate_limiter.reset()
    email_service._test_outbox.clear()
    app = create_app()
    with TestClient(app) as tc:
        tc.db = db  # type: ignore[attr-defined]
        yield tc
    db.close()


def _register_and_verify(client: TestClient, username: str, email: str, password: str = "StrongPass1"):
    r = client.post(
        "/api/v1/auth/register",
        json={
            "username": username,
            "email": email,
            "password": password,
            "confirm_password": password,
        },
    )
    assert r.status_code == 201, r.text
    msg = email_service.pop_last_test_email(email)
    assert msg is not None and msg["code"]
    rv = client.post("/api/v1/auth/verify-email", json={"email": email, "code": msg["code"]})
    assert rv.status_code == 200, rv.text
    data = rv.json()
    return data["access_token"], data["user"], msg["code"]


def test_health_and_readiness(client: TestClient):
    assert client.get("/health").status_code == 200
    r = client.get("/ready")
    assert r.status_code == 200
    assert r.json()["database"] == "connected"


def test_registration_validation_and_duplicates(client: TestClient):
    # Invalid email
    r = client.post("/api/v1/auth/register", json={"username": "alice", "email": "not-an-email", "password": "StrongPass1", "confirm_password": "StrongPass1"})
    assert r.status_code == 422

    # Weak password
    r = client.post("/api/v1/auth/register", json={"username": "alice", "email": "alice@example.com", "password": "weak", "confirm_password": "weak"})
    assert r.status_code in (400, 422)

    # Valid registration
    r = client.post("/api/v1/auth/register", json={"username": "alice", "email": "alice@example.com", "password": "StrongPass1", "confirm_password": "StrongPass1"})
    assert r.status_code == 201
    # Never expose dev_code in test/production
    assert r.json().get("dev_code") is None

    # Duplicate username
    r = client.post("/api/v1/auth/register", json={"username": "alice", "email": "other@example.com", "password": "StrongPass1", "confirm_password": "StrongPass1"})
    assert r.status_code == 409

    # Duplicate email
    r = client.post("/api/v1/auth/register", json={"username": "bob_user", "email": "alice@example.com", "password": "StrongPass1", "confirm_password": "StrongPass1"})
    assert r.status_code == 409


def test_verification_expiry_and_reuse_blocked(client: TestClient):
    token, user, code = _register_and_verify(client, "veruser", "ver@example.com")
    assert user["email_verified"] is True
    assert token

    # Reusing the same code must fail
    r = client.post("/api/v1/auth/verify-email", json={"email": "ver@example.com", "code": code})
    assert r.status_code == 400

    # Expired code test
    client.post("/api/v1/auth/register", json={"username": "expuser", "email": "exp@example.com", "password": "StrongPass1", "confirm_password": "StrongPass1"})
    msg = email_service.pop_last_test_email("exp@example.com")
    past = (datetime.now(timezone.utc) - timedelta(minutes=20)).isoformat()
    client.db.execute("UPDATE verification_codes SET expires_at = ? WHERE email = ?", (past, "exp@example.com"))
    r = client.post("/api/v1/auth/verify-email", json={"email": "exp@example.com", "code": msg["code"]})
    assert r.status_code == 400


def test_password_login_username_and_email_and_logout(client: TestClient):
    _register_and_verify(client, "aashish", "aashish@example.com", "StrongPass1")

    # Login by username
    r1 = client.post("/api/v1/auth/login", json={"identifier": "aashish", "password": "StrongPass1"})
    assert r1.status_code == 200
    tok1 = r1.json()["access_token"]

    # Login by email
    r2 = client.post("/api/v1/auth/login", json={"identifier": "aashish@example.com", "password": "StrongPass1"})
    assert r2.status_code == 200

    # Access protected route
    me = client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {tok1}"})
    assert me.status_code == 200
    assert me.json()["username"] == "aashish"

    # Logout revokes session immediately
    lo = client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {tok1}"})
    assert lo.status_code == 200
    me_after = client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {tok1}"})
    assert me_after.status_code == 401


def test_email_otp_login_and_attempt_limits(client: TestClient):
    _register_and_verify(client, "otpuser", "otp@example.com", "StrongPass1")

    # Request OTP
    r = client.post("/api/v1/auth/request-otp", json={"email": "otp@example.com"})
    assert r.status_code == 200
    msg = email_service.pop_last_test_email("otp@example.com")
    assert msg is not None

    # Wrong OTP attempts exhaust max attempts (5)
    for _ in range(4):
        bad = client.post("/api/v1/auth/verify-otp", json={"email": "otp@example.com", "code": "000000"})
        assert bad.status_code == 400
    locked = client.post("/api/v1/auth/verify-otp", json={"email": "otp@example.com", "code": "000000"})
    assert locked.status_code == 429

    # Fresh OTP succeeds
    client.post("/api/v1/auth/request-otp", json={"email": "otp@example.com"})
    msg2 = email_service.pop_last_test_email("otp@example.com")
    ok = client.post("/api/v1/auth/verify-otp", json={"email": "otp@example.com", "code": msg2["code"]})
    assert ok.status_code == 200
    assert ok.json()["access_token"]

    # Replay fails
    replay = client.post("/api/v1/auth/verify-otp", json={"email": "otp@example.com", "code": msg2["code"]})
    assert replay.status_code == 400


def test_password_reset_flow(client: TestClient):
    old_tok, _, _ = _register_and_verify(client, "resetuser", "reset@example.com", "OldPass123")
    r = client.post("/api/v1/auth/forgot-password", json={"email": "reset@example.com"})
    assert r.status_code == 200
    msg = email_service.pop_last_test_email("reset@example.com")
    assert msg is not None

    rr = client.post(
        "/api/v1/auth/reset-password",
        json={
            "email": "reset@example.com",
            "code": msg["code"],
            "new_password": "NewPass456",
            "confirm_password": "NewPass456",
        },
    )
    assert rr.status_code == 200

    # Old session revoked after password reset
    assert client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {old_tok}"}).status_code == 401

    # Old password fails, new password works
    assert client.post("/api/v1/auth/login", json={"identifier": "resetuser", "password": "OldPass123"}).status_code == 401
    assert client.post("/api/v1/auth/login", json={"identifier": "resetuser", "password": "NewPass456"}).status_code == 200


def test_unauthorized_and_cross_user_isolation(client: TestClient):
    # Unauthenticated access rejected
    assert client.get("/api/v1/outings").status_code == 401

    tok_a, _, _ = _register_and_verify(client, "owner_a", "a@example.com")
    tok_b, _, _ = _register_and_verify(client, "owner_b", "b@example.com")

    headers_a = {"Authorization": f"Bearer {tok_a}"}
    headers_b = {"Authorization": f"Bearer {tok_b}"}

    out = client.post(
        "/api/v1/outings",
        json={"name": "Private Dinner", "date": "2026-12-20", "currency": "INR"},
        headers=headers_a,
    )
    assert out.status_code == 201
    outing_id = out.json()["id"]

    # User B cannot read, update, or delete User A's outing
    assert client.get(f"/api/v1/outings/{outing_id}", headers=headers_b).status_code == 403
    assert client.patch(f"/api/v1/outings/{outing_id}", json={"name": "Hacked"}, headers=headers_b).status_code == 403
    assert client.delete(f"/api/v1/outings/{outing_id}", headers=headers_b).status_code == 403


def test_full_outing_expense_settlement_share_and_export_workflow(client: TestClient):
    tok, _, _ = _register_and_verify(client, "host_user", "host@example.com")
    headers = {"Authorization": f"Bearer {tok}"}

    out = client.post(
        "/api/v1/outings",
        json={"name": "Dinner at Restaurant XYZ", "date": "2026-12-22", "location": "Indiranagar", "currency": "INR"},
        headers=headers,
    )
    assert out.status_code == 201
    oid = out.json()["id"]

    p_a = client.post(f"/api/v1/outings/{oid}/participants", json={"name": "Aashish"}, headers=headers).json()["id"]
    p_r = client.post(f"/api/v1/outings/{oid}/participants", json={"name": "Ranjan"}, headers=headers).json()["id"]

    # Shared chicken soup 185 paid by Aashish
    e1 = client.post(
        f"/api/v1/outings/{oid}/expenses",
        json={
            "description": "Chicken soup",
            "category": "Food",
            "amount": 185.00,
            "quantity": 2,
            "payer_participant_id": p_a,
            "split_method": "equal",
            "allocations": [{"participant_id": p_a}, {"participant_id": p_r}],
            "date": "2026-12-22",
        },
        headers=headers,
    )
    assert e1.status_code == 201
    exp_id = e1.json()["expense"]["id"]

    # Individual dish for Ranjan paid by Aashish
    e2 = client.post(
        f"/api/v1/outings/{oid}/expenses",
        json={
            "description": "Missi roti",
            "category": "Food",
            "amount": 80.00,
            "quantity": 1,
            "payer_participant_id": p_a,
            "split_method": "individual",
            "allocations": [{"participant_id": p_r}],
            "date": "2026-12-22",
        },
        headers=headers,
    )
    assert e2.status_code == 201

    # Ranjan owes 92.50 + 80.00 = 172.50
    summary = client.get(f"/api/v1/outings/{oid}/summary", headers=headers).json()
    assert summary["grand_total_minor"] == 26500
    assert summary["balance_sum_minor"] == 0
    assert summary["suggested_settlements"][0]["amount_minor"] == 17250

    # Partial payment of 100.00
    pay = client.post(
        f"/api/v1/outings/{oid}/settlements",
        json={
            "payer_participant_id": p_r,
            "receiver_participant_id": p_a,
            "amount": 100.00,
            "payment_date": "2026-12-23",
            "reference": "UPI-1234",
        },
        headers=headers,
    )
    assert pay.status_code == 201
    assert pay.json()["payment"]["status"] == "partial"
    assert pay.json()["summary"]["suggested_settlements"][0]["amount_minor"] == 7250

    # Overpayment rejected
    overpay = client.post(
        f"/api/v1/outings/{oid}/settlements",
        json={
            "payer_participant_id": p_r,
            "receiver_participant_id": p_a,
            "amount": 200.00,
            "payment_date": "2026-12-23",
        },
        headers=headers,
    )
    assert overpay.status_code == 400

    # Edit expense after payment recalculates cleanly
    edit = client.patch(
        f"/api/v1/expenses/{exp_id}",
        json={"amount": 200.00},
        headers=headers,
    )
    assert edit.status_code == 200
    assert edit.json()["summary"]["suggested_settlements"][0]["amount_minor"] == 8000

    # Share link read-only works & revocation stops access
    share = client.post(f"/api/v1/outings/{oid}/share", headers=headers).json()
    pub = client.get(f"/api/v1/shared/{share['token']}")
    assert pub.status_code == 200
    assert pub.json()["read_only"] is True
    assert "owner_id" not in pub.json()["outing"]

    rev = client.delete(f"/api/v1/share/{share['id']}", headers=headers)
    assert rev.status_code == 200
    assert client.get(f"/api/v1/shared/{share['token']}").status_code == 404

    # CSV and PDF exports return real payloads
    csv_resp = client.get(f"/api/v1/outings/{oid}/export/csv", headers=headers)
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.headers["content-type"]
    assert "Chicken soup" in csv_resp.text

    pdf_resp = client.get(f"/api/v1/outings/{oid}/export/pdf", headers=headers)
    assert pdf_resp.status_code == 200
    assert pdf_resp.headers["content-type"] == "application/pdf"
    assert pdf_resp.content.startswith(b"%PDF")
