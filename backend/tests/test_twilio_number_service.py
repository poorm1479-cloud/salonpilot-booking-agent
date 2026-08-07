"""Tests for Twilio phone number provisioning service."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from requests.exceptions import Timeout as RequestsTimeout
from twilio.base.exceptions import TwilioRestException

from app.db.twilio_number_service import (
    _HTTP_TIMEOUT_SECONDS,
    PhoneNumberProvisioningError,
    TwilioNumberService,
    webhook_urls_from_public_base,
)


@pytest.fixture
def env_ready(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TWILIO_ACCOUNT_SID", "ACtest")
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", "token-test")
    monkeypatch.setenv("PUBLIC_BASE_URL", "https://api.example.com")
    monkeypatch.delenv("TWILIO_TEST_PHONE_NUMBER", raising=False)


def _number(e164: str) -> SimpleNamespace:
    return SimpleNamespace(phone_number=e164)


def _service_with_mock_client() -> tuple[TwilioNumberService, MagicMock, MagicMock]:
    client = MagicMock()
    local = client.available_phone_numbers.return_value.local
    create = client.incoming_phone_numbers.create
    create.side_effect = lambda **kwargs: SimpleNamespace(
        phone_number=kwargs["phone_number"]
    )
    return TwilioNumberService(client=client), local, create


def test_webhook_urls_from_public_base_strips_trailing_slash(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("PUBLIC_BASE_URL", "https://api.example.com/")
    voice, sms = webhook_urls_from_public_base()
    assert voice == "https://api.example.com/twilio/voice"
    assert sms == "https://api.example.com/twilio/sms"


def test_webhook_urls_missing_public_base_url(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("PUBLIC_BASE_URL", raising=False)
    with pytest.raises(PhoneNumberProvisioningError, match="PUBLIC_BASE_URL"):
        webhook_urls_from_public_base()


def test_missing_twilio_credentials_raise(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("TWILIO_ACCOUNT_SID", raising=False)
    monkeypatch.delenv("TWILIO_AUTH_TOKEN", raising=False)
    monkeypatch.setenv("PUBLIC_BASE_URL", "https://api.example.com")

    service = TwilioNumberService()
    with pytest.raises(PhoneNumberProvisioningError, match="TWILIO_ACCOUNT_SID"):
        service.search_and_purchase_number(
            lat=41.87,
            lng=-87.62,
            zip_code=None,
            salon_name="Salon",
        )


def test_tier1_success_near_lat_long(env_ready, caplog):
    import logging

    service, local, create = _service_with_mock_client()
    local.list.side_effect = [[_number("+13125550100")]]
    caplog.set_level(logging.INFO, logger="app.db.twilio_number_service")

    result = service.search_and_purchase_number(
        lat=41.8781,
        lng=-87.6298,
        zip_code="60601",
        salon_name="Luxe Salon",
    )

    assert result.phone_number == "+13125550100"
    assert result.was_test_reuse is False
    assert local.list.call_count == 1
    assert local.list.call_args.kwargs["near_lat_long"] == "41.8781,-87.6298"
    assert local.list.call_args.kwargs["distance"] == 25
    create.assert_called_once()
    assert create.call_args.kwargs["phone_number"] == "+13125550100"
    assert create.call_args.kwargs["voice_url"] == "https://api.example.com/twilio/voice"
    assert create.call_args.kwargs["sms_url"] == "https://api.example.com/twilio/sms"
    assert create.call_args.kwargs["voice_method"] == "POST"
    assert create.call_args.kwargs["sms_method"] == "POST"
    assert create.call_args.kwargs["friendly_name"] == "Luxe Salon"
    assert "tier=1" in caplog.text


def test_tier1_empty_escalates_to_tier2(env_ready, caplog):
    import logging

    service, local, create = _service_with_mock_client()
    local.list.side_effect = [
        [],
        [_number("+13125550200")],
    ]
    caplog.set_level(logging.INFO, logger="app.db.twilio_number_service")

    result = service.search_and_purchase_number(
        lat=41.8781,
        lng=-87.6298,
        zip_code=None,
        salon_name="Salon",
    )

    assert result.phone_number == "+13125550200"
    assert result.was_test_reuse is False
    assert local.list.call_count == 2
    assert local.list.call_args_list[0].kwargs["distance"] == 25
    assert local.list.call_args_list[1].kwargs["distance"] == 100
    create.assert_called_once_with(
        phone_number="+13125550200",
        voice_url="https://api.example.com/twilio/voice",
        voice_method="POST",
        sms_url="https://api.example.com/twilio/sms",
        sms_method="POST",
        friendly_name="Salon",
    )
    assert "tier=2" in caplog.text


def test_tier2_empty_falls_through_to_tier3_zip(env_ready, caplog):
    import logging

    service, local, _create = _service_with_mock_client()
    local.list.side_effect = [
        [],  # tier 1
        [],  # tier 2
        [_number("+13125550300")],  # tier 3 zip
    ]
    caplog.set_level(logging.INFO, logger="app.db.twilio_number_service")

    with patch(
        "app.db.twilio_number_service._state_code_for_zip",
        return_value="IL",
    ):
        result = service.search_and_purchase_number(
            lat=41.8781,
            lng=-87.6298,
            zip_code="60601",
            salon_name="Salon",
        )

    assert result.phone_number == "+13125550300"
    assert result.was_test_reuse is False
    assert local.list.call_count == 3
    assert local.list.call_args_list[2].kwargs["in_postal_code"] == "60601"
    assert "tier=3" in caplog.text
    assert "zip_code=60601" in caplog.text
    assert "state_code=IL" in caplog.text


def test_tier3_empty_falls_through_to_tier4_nationwide(env_ready, caplog):
    import logging

    service, local, _create = _service_with_mock_client()
    local.list.side_effect = [
        [],  # zip search
        [_number("+18005550100")],  # nationwide
    ]
    caplog.set_level(logging.INFO, logger="app.db.twilio_number_service")

    result = service.search_and_purchase_number(
        lat=None,
        lng=None,
        zip_code="60601",
        salon_name="Salon",
    )

    assert result.phone_number == "+18005550100"
    assert result.was_test_reuse is False
    assert local.list.call_count == 2
    assert local.list.call_args_list[0].kwargs["in_postal_code"] == "60601"
    # Nationwide call has no geo filters
    nationwide_kwargs = local.list.call_args_list[1].kwargs
    assert nationwide_kwargs["voice_enabled"] is True
    assert nationwide_kwargs["sms_enabled"] is True
    assert nationwide_kwargs["limit"] == 1
    assert "near_lat_long" not in nationwide_kwargs
    assert "in_postal_code" not in nationwide_kwargs
    assert "tier=4" in caplog.text


def test_purchase_failure_raises_phone_number_provisioning_error(env_ready):
    service, local, create = _service_with_mock_client()
    local.list.return_value = [_number("+13125550100")]
    create.side_effect = TwilioRestException(
        status=400,
        uri="/2010-04-01/Accounts/ACtest/IncomingPhoneNumbers.json",
        msg="Purchase failed",
    )

    with pytest.raises(PhoneNumberProvisioningError, match="provisioning failed"):
        service.search_and_purchase_number(
            lat=41.0,
            lng=-87.0,
            zip_code=None,
            salon_name="Salon",
        )


def test_no_numbers_at_any_tier_raises(env_ready):
    service, local, create = _service_with_mock_client()
    local.list.return_value = []

    with pytest.raises(PhoneNumberProvisioningError, match="No available"):
        service.search_and_purchase_number(
            lat=None,
            lng=None,
            zip_code=None,
            salon_name="Salon",
        )

    create.assert_not_called()


def test_test_phone_number_reuses_owned_number_without_purchase(
    env_ready, monkeypatch: pytest.MonkeyPatch, caplog
):
    import logging

    monkeypatch.setenv("TWILIO_TEST_PHONE_NUMBER", "+15551234567")
    client = MagicMock()
    create = client.incoming_phone_numbers.create
    existing = MagicMock()
    existing.phone_number = "+15551234567"
    client.incoming_phone_numbers.list.return_value = [existing]
    service = TwilioNumberService(client=client)
    local = client.available_phone_numbers.return_value.local
    caplog.set_level(logging.WARNING, logger="app.db.twilio_number_service")

    result = service.search_and_purchase_number(
        lat=41.8781,
        lng=-87.6298,
        zip_code="60601",
        salon_name="Test Salon",
    )

    assert result.phone_number == "+15551234567"
    assert result.was_test_reuse is True
    create.assert_not_called()
    local.list.assert_not_called()
    client.incoming_phone_numbers.list.assert_called_once_with(
        phone_number="+15551234567",
        limit=1,
    )
    existing.update.assert_called_once_with(
        voice_url="https://api.example.com/twilio/voice",
        voice_method="POST",
        sms_url="https://api.example.com/twilio/sms",
        sms_method="POST",
        friendly_name="Test Salon",
    )
    assert "TWILIO_TEST_PHONE_NUMBER is set" in caplog.text
    assert "reusing existing number" in caplog.text


def test_test_phone_number_missing_owned_number_raises(
    env_ready, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("TWILIO_TEST_PHONE_NUMBER", "+15551234567")
    client = MagicMock()
    create = client.incoming_phone_numbers.create
    client.incoming_phone_numbers.list.return_value = []
    service = TwilioNumberService(client=client)

    with pytest.raises(PhoneNumberProvisioningError, match="was not found"):
        service.search_and_purchase_number(
            lat=None,
            lng=None,
            zip_code=None,
            salon_name="Salon",
        )

    create.assert_not_called()


def test_release_number_deletes_existing_resource(env_ready):
    client = MagicMock()
    existing = MagicMock()
    client.incoming_phone_numbers.list.return_value = [existing]
    service = TwilioNumberService(client=client)

    service.release_number("+13125550100")

    client.incoming_phone_numbers.list.assert_called_once_with(
        phone_number="+13125550100",
        limit=1,
    )
    existing.delete.assert_called_once_with()


def test_release_number_missing_is_noop(env_ready):
    client = MagicMock()
    client.incoming_phone_numbers.list.return_value = []
    service = TwilioNumberService(client=client)

    service.release_number("+13125550100")

    client.incoming_phone_numbers.list.assert_called_once_with(
        phone_number="+13125550100",
        limit=1,
    )


def test_release_number_twilio_error_wraps(env_ready):
    client = MagicMock()
    client.incoming_phone_numbers.list.side_effect = TwilioRestException(
        status=500,
        uri="/IncomingPhoneNumbers.json",
        msg="boom",
    )
    service = TwilioNumberService(client=client)

    with pytest.raises(PhoneNumberProvisioningError, match="release failed"):
        service.release_number("+13125550100")


def test_client_uses_http_timeout(env_ready):
    service = TwilioNumberService()
    with patch("app.db.twilio_number_service.Client") as client_cls:
        with patch("app.db.twilio_number_service.TwilioHttpClient") as http_client_cls:
            http_client = MagicMock()
            http_client_cls.return_value = http_client
            client_cls.return_value = MagicMock()

            _ = service._client

            http_client_cls.assert_called_once_with(timeout=_HTTP_TIMEOUT_SECONDS)
            client_cls.assert_called_once_with(
                "ACtest",
                "token-test",
                http_client=http_client,
            )


def test_search_and_purchase_wraps_http_timeout(env_ready):
    service, local, create = _service_with_mock_client()
    local.list.side_effect = RequestsTimeout("timed out")

    with pytest.raises(PhoneNumberProvisioningError, match="provisioning failed"):
        service.search_and_purchase_number(
            lat=41.0,
            lng=-87.0,
            zip_code=None,
            salon_name="Salon",
        )

    create.assert_not_called()


def test_release_number_wraps_http_timeout(env_ready):
    client = MagicMock()
    client.incoming_phone_numbers.list.side_effect = RequestsTimeout("timed out")
    service = TwilioNumberService(client=client)

    with pytest.raises(PhoneNumberProvisioningError, match="release failed"):
        service.release_number("+13125550100")
