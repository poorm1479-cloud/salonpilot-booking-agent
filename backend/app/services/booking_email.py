"""Transactional booking confirmation emails (Resend)."""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass

import httpx

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class BookingEmailPayload:
    to_email: str
    customer_name: str
    salon_name: str
    service_name: str
    date: str
    time: str
    staff_name: str
    status: str


def email_confirmations_enabled_for_tenant(tenant_id: str) -> bool:
    """Read Settings → Notifications email_confirmations_enabled (default True)."""
    from app.db.supabase_client import get_supabase_client

    client = get_supabase_client()
    response = (
        client.table("tenant_notification_settings")
        .select("email_confirmations_enabled")
        .eq("tenant_id", tenant_id)
        .maybe_single()
        .execute()
    )
    data = getattr(response, "data", None)
    if not isinstance(data, dict):
        return True
    value = data.get("email_confirmations_enabled")
    if isinstance(value, bool):
        return value
    return True


def maybe_send_booking_confirmation_email(payload: BookingEmailPayload) -> None:
    """Send when RESEND_API_KEY is configured; never raise to the request path."""
    api_key = (os.getenv("RESEND_API_KEY") or "").strip()
    if not api_key:
        logger.info(
            "RESEND_API_KEY not set; skipping booking email to %s",
            payload.to_email,
        )
        return

    from_addr = (
        os.getenv("EMAIL_FROM") or "SalonPilot <onboarding@resend.dev>"
    ).strip()
    confirmed = payload.status == "confirmed"
    subject = (
        f"Booking confirmed at {payload.salon_name}"
        if confirmed
        else f"Booking request received — {payload.salon_name}"
    )
    heading = (
        "You're booked!"
        if confirmed
        else "We received your booking request"
    )
    body_line = (
        f"Hi {payload.customer_name}, your appointment is confirmed."
        if confirmed
        else (
            f"Hi {payload.customer_name}, your booking is pending confirmation. "
            "We'll let you know once it's approved."
        )
    )
    details = (
        f"{payload.service_name}\n"
        f"{payload.date} at {payload.time}\n"
        f"with {payload.staff_name}\n"
        f"at {payload.salon_name}"
    )
    html = f"""
    <div style="font-family: system-ui, sans-serif; line-height: 1.5; color: #111;">
      <h1 style="font-size: 20px;">{heading}</h1>
      <p>{body_line}</p>
      <pre style="background:#f6f6f6;padding:12px;border-radius:8px;">{details}</pre>
      <p style="color:#666;font-size:13px;">Powered by SalonPilot</p>
    </div>
    """
    text = f"{heading}\n\n{body_line}\n\n{details}\n"

    try:
        response = httpx.post(
            "https://api.resend.com/emails",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "from": from_addr,
                "to": [payload.to_email],
                "subject": subject,
                "html": html,
                "text": text,
            },
            timeout=15.0,
        )
        if response.status_code >= 400:
            logger.warning(
                "Resend booking email failed (%s): %s",
                response.status_code,
                response.text[:500],
            )
            return
        logger.info("Sent booking confirmation email to %s", payload.to_email)
    except Exception:
        logger.exception("Failed to send booking confirmation email")


def send_public_booking_email_if_enabled(
    *,
    tenant_id: str,
    customer_email: str | None,
    customer_name: str,
    salon_name: str,
    service_name: str,
    date: str,
    time: str,
    staff_name: str,
    status: str,
) -> None:
    email = (customer_email or "").strip().lower()
    if not email:
        return
    try:
        if not email_confirmations_enabled_for_tenant(tenant_id):
            logger.info(
                "Email confirmations disabled for tenant %s; skip send",
                tenant_id,
            )
            return
    except Exception:
        logger.exception(
            "Could not load notification settings for tenant %s",
            tenant_id,
        )
        return

    maybe_send_booking_confirmation_email(
        BookingEmailPayload(
            to_email=email,
            customer_name=customer_name,
            salon_name=salon_name or "the salon",
            service_name=service_name,
            date=date,
            time=time,
            staff_name=staff_name,
            status=status,
        )
    )
