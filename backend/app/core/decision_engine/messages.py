"""Assistant-facing copy for decisions (pure, no I/O)."""

from app.core.decision_engine.conditions import parse_offered_slot_id
from app.schemas.action import ActionErrorCode
from app.schemas.enums.action import ActionEnum
from app.schemas.enums.intent import IntentEnum


def message_for_action(command_type: ActionEnum, *, success: bool) -> str | None:
    if command_type == ActionEnum.SEARCH_SLOTS and success:
        return "I found available times."
    if command_type == ActionEnum.OFFER_SLOTS:
        return "Here are the available times."
    if command_type == ActionEnum.CONFIRM_BOOKING:
        return "Shall I confirm this booking?"
    if command_type == ActionEnum.CREATE_BOOKING and success:
        return "Your booking is confirmed."
    if command_type == ActionEnum.CANCEL_BOOKING and success:
        return "Your appointment has been cancelled."
    if command_type == ActionEnum.TRANSFER_AGENT:
        return "I'll connect you with a team member."
    return None


def ask_prompt(command_type: ActionEnum, *, for_cancel: bool = False) -> str:
    if command_type == ActionEnum.ASK_SERVICE:
        return (
            "Which service was the appointment for?"
            if for_cancel
            else "Which service would you like to book?"
        )
    if command_type == ActionEnum.ASK_DATE:
        return (
            "What date was the appointment on?"
            if for_cancel
            else "What date would you prefer?"
        )
    if command_type == ActionEnum.ASK_TIME:
        return (
            "What time was the appointment at?"
            if for_cancel
            else "What time would you prefer?"
        )
    if command_type == ActionEnum.ASK_STAFF:
        return (
            "Which staff member was it with?"
            if for_cancel
            else "Which staff member would you prefer?"
        )
    if command_type == ActionEnum.ASK_NAME:
        return "May I have your name for the booking?"
    if command_type == ActionEnum.ASK_PHONE:
        return (
            "What's the phone number on the appointment?"
            if for_cancel
            else "What's the best phone number for your booking confirmation?"
        )
    return fallback_prompt()


def invalid_phone_format_prompt() -> str:
    return (
        "That number doesn't look valid. "
        "Please use digits only, for example 010-1234-5678."
    )


def confirm_cancel_prompt(service: str, date: str, time: str) -> str:
    return (
        f"Would you like to cancel your {service} appointment on {date} at {time}?"
    )


def format_cancel_booking_short_date(iso_date: str) -> str:
    text = iso_date.strip()
    if not text:
        return text
    try:
        from datetime import date as date_cls

        parsed = date_cls.fromisoformat(text)
    except ValueError:
        return text
    return f"{parsed.strftime('%b')} {parsed.day}"


def format_cancel_booking_option(booking: dict[str, str], index: int) -> str:
    service = booking.get("service", "appointment")
    date_label = format_cancel_booking_short_date(booking.get("date", ""))
    return f"{index}) {service} on {date_label}"


def select_cancel_booking_prompt(bookings: list[dict[str, str]]) -> str:
    options = ", ".join(
        format_cancel_booking_option(booking, index)
        for index, booking in enumerate(bookings, start=1)
    )
    return (
        f"I found a few upcoming appointments: {options}. "
        "Which one would you like to cancel?"
    )


def reselect_cancel_booking_prompt(bookings: list[dict[str, str]]) -> str:
    options = ", ".join(
        format_cancel_booking_option(booking, index)
        for index, booking in enumerate(bookings, start=1)
    )
    return (
        "I didn't catch which appointment you meant. "
        f"Please pick one of these: {options}."
    )


def no_upcoming_bookings_prompt() -> str:
    return (
        "I couldn't find any upcoming appointments under that number. "
        "Could you double check the number?"
    )


def cancel_confirmation_clarify_prompt() -> str:
    return (
        "Sorry, I didn't catch that — should I cancel that appointment? "
        "Please reply yes or no."
    )


def confirm_booking_prompt(
    service: str,
    price_text: str,
    date: str,
    time: str,
) -> str:
    return (
        f"Ready to book {service} ({price_text}) on {date} at {time}? "
        "Just say yes or no."
    )


def confirm_booking_clarify_prompt() -> str:
    return (
        "Sorry, I didn't catch that — should I book this appointment? "
        "Please reply yes or no."
    )


def booking_confirmation_declined_prompt() -> str:
    return "No problem — what date and time would work better?"


def confirm_cancel_name_prompt() -> str:
    return "To confirm the cancellation, may I have your name please?"


def retry_confirm_cancel_name_prompt() -> str:
    return "Could you please tell me your name one more time?"


def cancel_aborted_prompt() -> str:
    return "Got it, I won't cancel that appointment."


def cancel_name_verification_transfer_prompt() -> str:
    return "I'll connect you with a team member to verify that."


def phone_confirmation_clarify_prompt() -> str:
    return (
        "Sorry, I didn't catch that — is the number I read back correct? "
        "Please reply yes or no."
    )


def confirm_phone_prompt(phone: str) -> str:
    return f"I have your number as {phone} — is that right for your booking confirmation?"


def change_not_supported_prompt() -> str:
    return (
        "Sorry, we don't support rescheduling appointments yet. "
        "Would you like to cancel your existing booking and make a new one instead?"
    )


def greeting_prompt() -> str:
    return (
        "Hi there! Would you like help booking an appointment, "
        "or do you have a question I can help with?"
    )


def fallback_prompt() -> str:
    return "Could you tell me a bit more about what you need?"


def message_for_info_intent(intent: IntentEnum) -> str:
    if intent == IntentEnum.ASK_SERVICE:
        return (
            "We offer a variety of services. "
            "I'll have someone confirm the details for you — "
            "would you like help booking an appointment?"
        )
    if intent == IntentEnum.ASK_PRICE:
        return ask_price_which_service_prompt()
    if intent == IntentEnum.ASK_HOURS:
        return (
            "I'll check the exact business hours with someone for you. "
            "Would you like help booking an appointment?"
        )
    if intent == IntentEnum.ASK_LOCATION:
        return (
            "Someone on our team can help with location details. "
            "Would you like help booking an appointment?"
        )
    return fallback_prompt()


def ask_price_which_service_prompt() -> str:
    return "Which service would you like pricing for?"


def message_for_service_price(service_name: str, price_text: str) -> str:
    return (
        f"{service_name}: {price_text}. "
        "Would you like help booking an appointment?"
    )


def booking_created_prompt(
    service_name: str,
    price_text: str,
    date: str,
    time: str,
) -> str:
    return f"Booked! {service_name} ({price_text}) on {date} at {time}."


def offer_services_prompt(offered_services: list[dict[str, str]]) -> str:
    options = ", ".join(
        f"{service.get('name', 'service')} ({service.get('price_text', '')})"
        for service in offered_services
    )
    return f"A few services match that — {options}. Which one?"


def reselect_service_prompt(offered_services: list[dict[str, str]]) -> str:
    options = ", ".join(
        f"{service.get('name', 'service')} ({service.get('price_text', '')})"
        for service in offered_services
    )
    return (
        "I didn't catch which service you meant. "
        f"Please pick one of these: {options}."
    )


def reselect_slot_prompt(offered_slots: list[str]) -> str:
    lines = [format_offered_slot_label(slot_id) for slot_id in offered_slots]
    options = "; ".join(lines)
    return (
        "I didn't catch which time you wanted. "
        f"Please pick one of these: {options}."
    )


def format_offered_slot_label(slot_id: str) -> str:
    date, time, staff = parse_offered_slot_id(slot_id)
    if not date and not time:
        return slot_id
    label = f"{date} at {time}" if date else time
    if staff:
        label = f"{label} with {staff}"
    return label


def end_prompt() -> str:
    return "Thank you."


def message_for_failure(
    command_type: ActionEnum,
    error_code: ActionErrorCode,
    *,
    invalid_field: str | None = None,
) -> str:
    if error_code == ActionErrorCode.ONBOARDING_INCOMPLETE:
        return (
            "Sorry, this salon has not finished onboarding yet. "
            "Please try again later."
        )
    if command_type == ActionEnum.CREATE_BOOKING:
        match error_code:
            case ActionErrorCode.SLOT_CONFLICT:
                return "That time was just booked by someone else — want me to find another?"
            case ActionErrorCode.VALIDATION_FAILED:
                if invalid_field == "time":
                    return (
                        "That doesn't look like a valid time — please use a format like "
                        "9 AM, 4:30 PM, or 16:00."
                    )
                return "That doesn't look like a valid time for this booking — could you give me another?"
            case ActionErrorCode.SYSTEM_ERROR:
                return "I'm having trouble completing the booking right now — let me connect you with someone."
    if command_type == ActionEnum.CONFIRM_BOOKING:
        match error_code:
            case ActionErrorCode.VALIDATION_FAILED:
                if invalid_field == "time":
                    return (
                        "That doesn't look like a valid time — please use a format like "
                        "9 AM, 4:30 PM, or 16:00."
                    )
                return "That doesn't look like a valid time for this booking — could you give me another?"
            case ActionErrorCode.SYSTEM_ERROR:
                return "I'm having trouble completing the booking right now — let me connect you with someone."
    if command_type == ActionEnum.FIND_CANCELABLE_BOOKING:
        match error_code:
            case ActionErrorCode.VALIDATION_FAILED:
                return "I couldn't find that booking to cancel — could you confirm the details?"
            case ActionErrorCode.SYSTEM_ERROR:
                return "I'm having trouble looking up that booking — let me connect you with someone."
    if command_type == ActionEnum.CANCEL_BOOKING:
        match error_code:
            case ActionErrorCode.VALIDATION_FAILED:
                return "I couldn't find that booking to cancel — could you confirm the details?"
            case ActionErrorCode.SYSTEM_ERROR:
                return "I'm having trouble cancelling that right now — let me connect you with someone."
            case ActionErrorCode.SLOT_CONFLICT:
                return fallback_prompt()
    if command_type == ActionEnum.SEARCH_SLOTS:
        match error_code:
            case ActionErrorCode.UNAVAILABLE:
                return "We're closed that day — would you like to try a different date?"
            case _:
                return "I couldn't find any open times for that — want to try a different day?"
    if command_type == ActionEnum.LOOKUP_SERVICE_PRICE:
        match error_code:
            case ActionErrorCode.VALIDATION_FAILED:
                return (
                    "I couldn't find that service. "
                    "Which service would you like pricing for?"
                )
            case ActionErrorCode.SYSTEM_ERROR:
                return (
                    "I'm having trouble looking up pricing right now — "
                    "let me connect you with someone."
                )
            case _:
                return ask_price_which_service_prompt()
    return fallback_prompt()
