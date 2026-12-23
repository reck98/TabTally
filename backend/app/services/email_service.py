"""Transactional email service supporting Resend, Brevo, and safe dev-only mode.

Security guarantees:
- Never logs OTPs, verification codes, or reset tokens in production.
- Never returns secret codes in API responses in production.
"""
from __future__ import annotations

import logging
from typing import Optional

import httpx

from app.core.config import get_settings

logger = logging.getLogger(__name__)


class EmailService:
    def __init__(self) -> None:
        # In-memory mailbox used strictly in automated tests (never in production)
        self._test_outbox: list[dict[str, str]] = []

    def _resolved_provider(self) -> str:
        settings = get_settings()
        explicit = settings.email_provider.lower().strip()
        if explicit in ("resend", "brevo", "dev"):
            return explicit
        if settings.email_provider_api_key.startswith("re_"):
            return "resend"
        if settings.email_provider_api_key.startswith("xkeysib-"):
            return "brevo"
        return "dev"

    def send_email(self, to_email: str, subject: str, html_body: str, text_body: str, dev_code: Optional[str] = None) -> bool:
        settings = get_settings()
        provider = self._resolved_provider()

        if settings.app_env == "test":
            self._test_outbox.append({
                "to": to_email,
                "subject": subject,
                "text": text_body,
                "code": dev_code or "",
            })
            return True

        if provider == "resend" and settings.email_provider_api_key:
            try:
                resp = httpx.post(
                    "https://api.resend.com/emails",
                    headers={
                        "Authorization": f"Bearer {settings.email_provider_api_key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "from": settings.email_from,
                        "to": [to_email],
                        "subject": subject,
                        "html": html_body,
                        "text": text_body,
                    },
                    timeout=10.0,
                )
                resp.raise_for_status()
                return True
            except Exception as exc:
                logger.error("Resend email delivery failed: %s", exc.__class__.__name__)
                return False

        if provider == "brevo" and settings.email_provider_api_key:
            try:
                sender_email = settings.email_from
                sender_name = "TabTally"
                if "<" in sender_email and ">" in sender_email:
                    sender_name = sender_email.split("<")[0].strip()
                    sender_email = sender_email.split("<")[1].split(">")[0].strip()
                resp = httpx.post(
                    "https://api.brevo.com/v3/smtp/email",
                    headers={
                        "api-key": settings.email_provider_api_key,
                        "Content-Type": "application/json",
                    },
                    json={
                        "sender": {"name": sender_name, "email": sender_email},
                        "to": [{"email": to_email}],
                        "subject": subject,
                        "htmlContent": html_body,
                        "textContent": text_body,
                    },
                    timeout=10.0,
                )
                resp.raise_for_status()
                return True
            except Exception as exc:
                logger.error("Brevo email delivery failed: %s", exc.__class__.__name__)
                return False

        if settings.is_production:
            logger.error("Email provider not configured in production; email was not sent.")
            return False

        # Safe development-only output (never runs in production)
        logger.warning("[DEV EMAIL ONLY] To: %s | Subject: %s | Code: %s", to_email, subject, dev_code or "N/A")
        self._test_outbox.append({
            "to": to_email,
            "subject": subject,
            "text": text_body,
            "code": dev_code or "",
        })
        return True

    def send_verification_code(self, to_email: str, code: str, expires_minutes: int = 10) -> bool:
        subject = "Verify your TabTally email"
        text = f"Your TabTally verification code is {code}. It expires in {expires_minutes} minutes."
        html = f"""
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background:#F1E2D1; padding:32px; color:#2b1815;">
          <div style="max-width:460px; margin:0 auto; background:#ffffff; border:1px solid #DCC3AA; border-radius:12px; padding:28px;">
            <h1 style="margin:0 0 12px; font-size:20px; color:#541A1A;">Verify your email</h1>
            <p style="margin:0 0 20px; font-size:15px; line-height:1.5;">Enter this code to complete your TabTally registration:</p>
            <div style="font-size:28px; letter-spacing:6px; font-weight:600; color:#810B38; background:#F1E2D1; padding:14px 18px; border-radius:8px; text-align:center;">{code}</div>
            <p style="margin:20px 0 0; font-size:13px; color:#6b4f4a;">This code expires in {expires_minutes} minutes. If you did not request it, you can ignore this email.</p>
          </div>
        </div>
        """
        return self.send_email(to_email, subject, html, text, dev_code=code)

    def send_login_otp(self, to_email: str, code: str, expires_minutes: int = 10) -> bool:
        subject = "Your TabTally sign-in code"
        text = f"Your TabTally one-time sign-in code is {code}. It expires in {expires_minutes} minutes."
        html = f"""
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background:#F1E2D1; padding:32px; color:#2b1815;">
          <div style="max-width:460px; margin:0 auto; background:#ffffff; border:1px solid #DCC3AA; border-radius:12px; padding:28px;">
            <h1 style="margin:0 0 12px; font-size:20px; color:#541A1A;">Sign in to TabTally</h1>
            <p style="margin:0 0 20px; font-size:15px; line-height:1.5;">Use this one-time code to sign in to your account:</p>
            <div style="font-size:28px; letter-spacing:6px; font-weight:600; color:#810B38; background:#F1E2D1; padding:14px 18px; border-radius:8px; text-align:center;">{code}</div>
            <p style="margin:20px 0 0; font-size:13px; color:#6b4f4a;">This code expires in {expires_minutes} minutes and can only be used once.</p>
          </div>
        </div>
        """
        return self.send_email(to_email, subject, html, text, dev_code=code)

    def send_password_reset(self, to_email: str, reset_code: str, expires_minutes: int = 15) -> bool:
        subject = "Reset your TabTally password"
        text = f"Your TabTally password reset code is {reset_code}. It expires in {expires_minutes} minutes."
        html = f"""
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background:#F1E2D1; padding:32px; color:#2b1815;">
          <div style="max-width:460px; margin:0 auto; background:#ffffff; border:1px solid #DCC3AA; border-radius:12px; padding:28px;">
            <h1 style="margin:0 0 12px; font-size:20px; color:#541A1A;">Reset your password</h1>
            <p style="margin:0 0 20px; font-size:15px; line-height:1.5;">Enter this code on the password reset page:</p>
            <div style="font-size:28px; letter-spacing:6px; font-weight:600; color:#810B38; background:#F1E2D1; padding:14px 18px; border-radius:8px; text-align:center;">{reset_code}</div>
            <p style="margin:20px 0 0; font-size:13px; color:#6b4f4a;">This code expires in {expires_minutes} minutes. If you did not request a reset, ignore this email.</p>
          </div>
        </div>
        """
        return self.send_email(to_email, subject, html, text, dev_code=reset_code)

    def pop_last_test_email(self, email: Optional[str] = None) -> Optional[dict[str, str]]:
        if not self._test_outbox:
            return None
        if email is None:
            return self._test_outbox.pop()
        for i in range(len(self._test_outbox) - 1, -1, -1):
            if self._test_outbox[i]["to"].lower() == email.lower():
                return self._test_outbox.pop(i)
        return None


email_service = EmailService()
