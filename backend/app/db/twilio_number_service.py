from __future__ import annotations

import logging
import math
import os
from dataclasses import dataclass
from typing import Any

import pgeocode
from twilio.base.exceptions import TwilioException
from twilio.http.http_client import TwilioHttpClient
from twilio.rest import Client

logger = logging.getLogger(__name__)

_VOICE_PATH = "/twilio/voice"
_SMS_PATH = "/twilio/sms"
_HTTP_TIMEOUT_SECONDS = 15.0


class PhoneNumberProvisioningError(Exception):
    """Twilio phone number search or purchase failed."""


@dataclass(frozen=True)
class ProvisionedPhoneNumber:
    phone_number: str
    was_test_reuse: bool


def webhook_urls_from_public_base(public_base_url: str | None = None) -> tuple[str, str]:
    """Build shared voice/sms webhook URLs from PUBLIC_BASE_URL."""
    base = (public_base_url if public_base_url is not None else os.getenv("PUBLIC_BASE_URL")) or ""
    base = base.strip().rstrip("/")
    if not base:
        raise PhoneNumberProvisioningError("PUBLIC_BASE_URL is not configured")
    return f"{base}{_VOICE_PATH}", f"{base}{_SMS_PATH}"


def _state_code_for_zip(zip_code: str) -> str | None:
    """Best-effort US state code lookup for logging only."""
    normalized = zip_code.strip()
    if not normalized:
        return None
    try:
        result = pgeocode.Nominatim("us").query_postal_code(normalized)
        state = getattr(result, "state_code", None)
        if state is None or (isinstance(state, float) and math.isnan(state)):
            return None
        text = str(state).strip()
        return text or None
    except Exception:
        logger.debug("Failed to resolve state for zip_code=%s", normalized, exc_info=True)
        return None


class TwilioNumberService:
    def __init__(self, client: Client | None = None) -> None:
        self._client_override = client
        test_number = (os.getenv("TWILIO_TEST_PHONE_NUMBER") or "").strip()
        self._test_phone_number = test_number or None

    @property
    def _client(self) -> Client:
        if self._client_override is not None:
            return self._client_override

        account_sid = os.getenv("TWILIO_ACCOUNT_SID")
        auth_token = os.getenv("TWILIO_AUTH_TOKEN")
        if not account_sid or not auth_token:
            raise PhoneNumberProvisioningError(
                "TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN must be configured"
            )
        http_client = TwilioHttpClient(timeout=_HTTP_TIMEOUT_SECONDS)
        return Client(account_sid, auth_token, http_client=http_client)

    def search_and_purchase_number(
        self,
        *,
        lat: float | None,
        lng: float | None,
        zip_code: str | None,
        salon_name: str,
    ) -> ProvisionedPhoneNumber:
        """Search available US local numbers by geography tiers, then purchase one."""
        try:
            voice_url, sms_url = webhook_urls_from_public_base()
            if self._test_phone_number:
                return self._reuse_test_number(
                    salon_name=salon_name,
                    voice_url=voice_url,
                    sms_url=sms_url,
                )
            available = self._search_available_number(lat=lat, lng=lng, zip_code=zip_code)
            return self._purchase_number(
                phone_number=available,
                salon_name=salon_name,
                voice_url=voice_url,
                sms_url=sms_url,
            )
        except PhoneNumberProvisioningError:
            raise
        except TwilioException as exc:
            raise PhoneNumberProvisioningError(
                f"Twilio phone number provisioning failed: {exc}"
            ) from exc
        except Exception as exc:
            raise PhoneNumberProvisioningError(
                f"Twilio phone number provisioning failed: {exc}"
            ) from exc

    def _reuse_test_number(
        self,
        *,
        salon_name: str,
        voice_url: str,
        sms_url: str,
    ) -> ProvisionedPhoneNumber:
        """Reconfigure an already-owned number for local testing (no purchase)."""
        logger.warning(
            "TWILIO_TEST_PHONE_NUMBER is set — reusing existing number %s "
            "instead of purchasing",
            self._test_phone_number,
        )
        owned = self._client.incoming_phone_numbers.list(
            phone_number=self._test_phone_number,
            limit=1,
        )
        if not owned:
            raise PhoneNumberProvisioningError(
                f"TWILIO_TEST_PHONE_NUMBER={self._test_phone_number} was not found "
                "on this Twilio account — check the number or unset the env var"
            )
        existing = owned[0]
        existing.update(
            voice_url=voice_url,
            voice_method="POST",
            sms_url=sms_url,
            sms_method="POST",
            friendly_name=salon_name,
        )
        reused = getattr(existing, "phone_number", None) or self._test_phone_number
        return ProvisionedPhoneNumber(
            phone_number=str(reused),
            was_test_reuse=True,
        )

    def _search_available_number(
        self,
        *,
        lat: float | None,
        lng: float | None,
        zip_code: str | None,
    ) -> str:
        local = self._client.available_phone_numbers("US").local

        if lat is not None and lng is not None:
            near = f"{lat},{lng}"
            numbers = local.list(
                near_lat_long=near,
                distance=25,
                voice_enabled=True,
                sms_enabled=True,
                limit=1,
            )
            if numbers:
                logger.info(
                    "Twilio number search succeeded at tier=1 near_lat_long=%s distance=25",
                    near,
                )
                return str(numbers[0].phone_number)

            numbers = local.list(
                near_lat_long=near,
                distance=100,
                voice_enabled=True,
                sms_enabled=True,
                limit=1,
            )
            if numbers:
                logger.info(
                    "Twilio number search succeeded at tier=2 near_lat_long=%s distance=100",
                    near,
                )
                return str(numbers[0].phone_number)

        normalized_zip = (zip_code or "").strip() or None
        if normalized_zip:
            numbers = local.list(
                in_postal_code=normalized_zip,
                voice_enabled=True,
                sms_enabled=True,
                limit=1,
            )
            if numbers:
                state_code = _state_code_for_zip(normalized_zip)
                logger.info(
                    "Twilio number search succeeded at tier=3 zip_code=%s state_code=%s",
                    normalized_zip,
                    state_code,
                )
                return str(numbers[0].phone_number)

        numbers = local.list(voice_enabled=True, sms_enabled=True, limit=1)
        if numbers:
            logger.info("Twilio number search succeeded at tier=4 (nationwide fallback)")
            return str(numbers[0].phone_number)

        raise PhoneNumberProvisioningError(
            "No available Twilio US local numbers found for any search tier"
        )

    def _purchase_number(
        self,
        *,
        phone_number: str,
        salon_name: str,
        voice_url: str,
        sms_url: str,
    ) -> ProvisionedPhoneNumber:
        created: Any = self._client.incoming_phone_numbers.create(
            phone_number=phone_number,
            voice_url=voice_url,
            voice_method="POST",
            sms_url=sms_url,
            sms_method="POST",
            friendly_name=salon_name,
        )
        purchased = getattr(created, "phone_number", None)
        if not purchased:
            raise PhoneNumberProvisioningError(
                "Twilio purchase returned no phone_number"
            )
        return ProvisionedPhoneNumber(
            phone_number=str(purchased),
            was_test_reuse=False,
        )

    def release_number(self, phone_number: str) -> None:
        """Release a previously purchased Twilio number, if it still exists."""
        try:
            owned = self._client.incoming_phone_numbers.list(
                phone_number=phone_number,
                limit=1,
            )
            if not owned:
                logger.info(
                    "Twilio number %s not found for release; assuming already released",
                    phone_number,
                )
                return
            owned[0].delete()
            logger.info("Released Twilio number %s", phone_number)
        except PhoneNumberProvisioningError:
            raise
        except TwilioException as exc:
            raise PhoneNumberProvisioningError(
                f"Twilio phone number release failed: {exc}"
            ) from exc
        except Exception as exc:
            raise PhoneNumberProvisioningError(
                f"Twilio phone number release failed: {exc}"
            ) from exc
