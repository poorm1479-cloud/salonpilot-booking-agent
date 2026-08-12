"""Unit tests for booking confirmation email helpers."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

from app.services.booking_email import (
    BookingEmailPayload,
    maybe_send_booking_confirmation_email,
    send_public_booking_email_if_enabled,
)


def test_maybe_send_skips_without_api_key(monkeypatch):
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    with patch("app.services.booking_email.httpx.post") as post:
        maybe_send_booking_confirmation_email(
            BookingEmailPayload(
                to_email="a@example.com",
                customer_name="Ada",
                salon_name="Cut Co",
                service_name="Cut",
                date="2026-08-20",
                time="10:00",
                staff_name="Alex",
                status="confirmed",
            )
        )
    post.assert_not_called()


def test_maybe_send_posts_to_resend(monkeypatch):
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("EMAIL_FROM", "Salon <book@example.com>")
    response = MagicMock()
    response.status_code = 200
    with patch("app.services.booking_email.httpx.post", return_value=response) as post:
        maybe_send_booking_confirmation_email(
            BookingEmailPayload(
                to_email="a@example.com",
                customer_name="Ada",
                salon_name="Cut Co",
                service_name="Cut",
                date="2026-08-20",
                time="10:00",
                staff_name="Alex",
                status="held",
            )
        )
    post.assert_called_once()
    kwargs = post.call_args.kwargs
    assert kwargs["headers"]["Authorization"] == "Bearer re_test"
    body = kwargs["json"]
    assert body["to"] == ["a@example.com"]
    assert "pending" in body["text"].lower() or "request" in body["subject"].lower()


def test_send_public_skips_when_disabled(monkeypatch):
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    with (
        patch(
            "app.services.booking_email.email_confirmations_enabled_for_tenant",
            return_value=False,
        ),
        patch("app.services.booking_email.maybe_send_booking_confirmation_email") as send,
    ):
        send_public_booking_email_if_enabled(
            tenant_id="t1",
            customer_email="a@example.com",
            customer_name="Ada",
            salon_name="Cut Co",
            service_name="Cut",
            date="2026-08-20",
            time="10:00",
            staff_name="Alex",
            status="confirmed",
        )
    send.assert_not_called()


def test_send_public_skips_without_email():
    with patch(
        "app.services.booking_email.maybe_send_booking_confirmation_email"
    ) as send:
        send_public_booking_email_if_enabled(
            tenant_id="t1",
            customer_email=None,
            customer_name="Ada",
            salon_name="Cut Co",
            service_name="Cut",
            date="2026-08-20",
            time="10:00",
            staff_name="Alex",
            status="confirmed",
        )
    send.assert_not_called()
