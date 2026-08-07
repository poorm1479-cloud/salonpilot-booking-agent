"""Channel-independent service price copy for voice (TTS) and SMS.

# TODO: services.price column is now unused; drop in a future migration once confirmed safe
"""

from __future__ import annotations

from app.db.booking_repository import ServiceRecord


def _format_money(amount: float) -> str:
    # TTS pronunciation check needed: confirm "$45" is spoken as money
    # (e.g. "forty-five dollars") rather than "dollar sign forty-five".
    # If Twilio TTS misreads currency, spell amounts out in words here.
    if float(amount).is_integer():
        return f"${int(amount)}"
    return f"${amount:g}"


def format_service_price(service: ServiceRecord) -> str:
    """Return a natural-language English phrase describing this service's price.

    Suitable for both voice (TTS) and SMS. No channel-specific formatting.
    Depends only on ``ServiceRecord`` — do not import Twilio or decision_engine.
    Does not fall back to the deprecated ``price`` column.
    """
    if service.requires_consultation:
        if service.price_min is not None:
            return (
                f"starting at {_format_money(service.price_min)}, "
                "with final pricing confirmed during your consultation"
            )
        return "priced after a consultation, since it depends on your hair"

    if service.price_min is None and service.price_max is None:
        return (
            "pricing isn't listed yet — I can have someone follow up with details"
        )

    if service.price_unit == "fixed" or (
        service.price_min is not None and service.price_min == service.price_max
    ):
        if service.price_min is not None:
            return _format_money(service.price_min)
        return (
            "pricing isn't listed yet — I can have someone follow up with details"
        )

    if service.price_unit == "starting_at":
        if service.price_min is not None:
            return f"starting at {_format_money(service.price_min)}"
        return (
            "pricing isn't listed yet — I can have someone follow up with details"
        )

    if service.price_min is not None and service.price_max is not None:
        return (
            f"between {_format_money(service.price_min)} and "
            f"{_format_money(service.price_max)}"
        )

    if service.price_min is not None:
        return f"starting at {_format_money(service.price_min)}"

    return "pricing isn't listed yet — I can have someone follow up with details"
