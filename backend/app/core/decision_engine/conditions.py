"""Read-only checks against conversation state."""

import re
from typing import Literal

from app.schemas.action import InvalidBookingField
from app.schemas.enums.stage import StageEnum
from app.schemas.nlu import EntityValue, NluResult
from app.schemas.state import BookingState, CustomerState, StateSnapshot

OfferedDictMatchMode = Literal["exact", "substring", "name_cascade"]


def _entity_value(entity: EntityValue) -> str | None:
    if entity.resolved is not None:
        return str(entity.resolved)
    text = entity.raw_text.strip()
    return text or None


def merged_booking(state: StateSnapshot, nlu_result: NluResult) -> BookingState:
    """Booking fields after applying NLU entities (does not mutate session)."""
    booking = state.booking.model_copy(deep=True)
    entity_map = nlu_result.entities

    if "service" in entity_map:
        value = _entity_value(entity_map["service"])
        if value is not None:
            booking.service = value
    if "date" in entity_map:
        value = _entity_value(entity_map["date"])
        if value is not None:
            booking.date = value
    if "time" in entity_map:
        value = _entity_value(entity_map["time"])
        if value is not None:
            booking.time = value
    if "staff" in entity_map:
        value = _entity_value(entity_map["staff"])
        if value is not None:
            booking.staff = value

    return booking


def has_service(booking: BookingState) -> bool:
    return booking.service is not None and booking.service.strip() != ""


def has_date(booking: BookingState) -> bool:
    return booking.date is not None and booking.date.strip() != ""


def has_time(booking: BookingState) -> bool:
    return booking.time is not None and booking.time.strip() != ""


def has_staff(booking: BookingState) -> bool:
    return booking.staff is not None and booking.staff.strip() != ""


def has_confirmed_phone(customer: CustomerState) -> bool:
    return (
        customer.phone_confirmed
        and customer.phone is not None
        and customer.phone.strip() != ""
    )


def is_ready_to_create_booking(state: StateSnapshot) -> bool:
    selected = state.selected_slot_id
    return selected is not None and selected.strip() != ""


_EXPLICIT_HUMAN_KEYWORDS: tuple[str, ...] = (
    "human",
    "agent",
    "representative",
    "operator",
    "someone",
    "talk to a person",
    "talk to someone",
    "real person",
    "live agent",
    "customer service",
    "connect me to",
    "speak to a",
    "speak with a",
)

_EXPLICIT_CANCEL_KEYWORDS: tuple[str, ...] = (
    "cancel",
    "cancellation",
    "call off",
    "cancelled",
    "canceled",
)

_DATE_RECOMMENDATION_KEYWORDS: tuple[str, ...] = (
    "recommend",
    "recommendation",
    "suggest",
    "suggestion",
    "first available",
    "earliest",
    "anytime",
    "any time",
    "whenever",
    "soonest",
    "next available",
    "what do you have",
    "what's available",
    "whats available",
)


def has_explicit_human_request(user_text: str) -> bool:
    """True when raw user text explicitly asks for a human (not NLU intent)."""
    text = user_text.strip().lower()
    if not text:
        return False
    return any(keyword in text for keyword in _EXPLICIT_HUMAN_KEYWORDS)


def has_explicit_cancel_request(user_text: str) -> bool:
    """True when raw user text explicitly requests cancellation."""
    text = user_text.strip().lower()
    if not text:
        return False
    return any(keyword in text for keyword in _EXPLICIT_CANCEL_KEYWORDS)


def has_date_recommendation_request(
    user_text: str,
    *,
    conversation_history: list[dict[str, str]] | None = None,
    nlu_result: NluResult | None = None,
) -> bool:
    """True when the user asks us to pick/recommend an available date."""
    if nlu_result is not None and "date" in nlu_result.entities:
        value = _entity_value(nlu_result.entities["date"])
        if value is not None:
            return False

    text = user_text.strip().lower()
    if text and any(keyword in text for keyword in _DATE_RECOMMENDATION_KEYWORDS):
        return True

    if conversation_history and confirmation_yes_text(text):
        for entry in reversed(conversation_history):
            if entry.get("role") != "assistant":
                continue
            assistant = (entry.get("text") or "").lower()
            return "recommend" in assistant
    return False


def confirmation_yes_text(text: str) -> bool:
    normalized = text.strip().lower()
    return normalized in {"yes", "yeah", "yep", "yup", "sure", "ok", "okay", "please"}


def is_awaiting_slot_selection(merged_state: StateSnapshot) -> bool:
    return bool(merged_state.offered_slots) and not is_ready_to_create_booking(
        merged_state,
    )


def is_awaiting_offered_selection(
    state: StateSnapshot,
    offered: list,
    *,
    stage: StageEnum | None = None,
) -> bool:
    """True when an offered list is non-empty, optionally gated on stage."""
    if stage is not None and state.stage != stage:
        return False
    return bool(offered)


def is_awaiting_service_selection(merged_state: StateSnapshot) -> bool:
    return is_awaiting_offered_selection(merged_state, merged_state.offered_services)


def is_awaiting_phone_confirmation(
    context_state: StateSnapshot,
    merged_state: StateSnapshot,
) -> bool:
    if context_state.stage != StageEnum.CONFIRMING:
        return False
    prior = context_state.customer
    if prior.phone is None or prior.phone.strip() == "":
        return False
    if prior.phone_confirmed:
        return False
    return True


def confirmation_yes(nlu_result: NluResult) -> bool:
    entity = nlu_result.entities.get("confirmation")
    if entity is None:
        return False
    value = (_entity_value(entity) or "").strip().lower()
    return value in {"yes", "y", "yeah", "yep", "correct", "right", "true"}


def confirmation_no(nlu_result: NluResult) -> bool:
    entity = nlu_result.entities.get("confirmation")
    if entity is None:
        return False
    value = (_entity_value(entity) or "").strip().lower()
    return value in {"no", "n", "nope", "false", "wrong", "incorrect"}


def names_roughly_match(spoken: str, stored: str) -> bool:
    """True when spoken and stored names match exactly or partially (case-insensitive)."""
    spoken_norm = spoken.strip().lower()
    stored_norm = stored.strip().lower()
    if not spoken_norm or not stored_norm:
        return False
    return (
        spoken_norm == stored_norm
        or spoken_norm in stored_norm
        or stored_norm in spoken_norm
    )


def spoken_name_from_input(nlu_result: NluResult, user_text: str) -> str:
    entity = nlu_result.entities.get("customer_name")
    if entity is not None:
        value = _entity_value(entity)
        if value is not None and value.strip():
            return value.strip()
    return user_text.strip()


def is_awaiting_cancel_phone_confirmation(
    context_state: StateSnapshot,
    merged_state: StateSnapshot,
) -> bool:
    if context_state.stage != StageEnum.CONFIRMING_CANCEL:
        return False
    prior = context_state.customer
    if prior.phone is None or prior.phone.strip() == "":
        return False
    if prior.phone_confirmed:
        return False
    return True


def is_awaiting_cancel_confirmation(context_state: StateSnapshot) -> bool:
    return context_state.stage == StageEnum.CONFIRM_CANCEL


def is_awaiting_booking_confirmation(context_state: StateSnapshot) -> bool:
    return context_state.stage == StageEnum.CONFIRM_BOOKING


def is_awaiting_cancel_selection(context_state: StateSnapshot) -> bool:
    return is_awaiting_offered_selection(
        context_state,
        context_state.offered_cancel_bookings,
        stage=StageEnum.CONFIRM_CANCEL_SELECT,
    )


def is_awaiting_cancel_name_confirmation(context_state: StateSnapshot) -> bool:
    return context_state.stage == StageEnum.CONFIRM_CANCEL_NAME


def has_customer_info(customer: CustomerState) -> bool:
    has_name = customer.name is not None and customer.name.strip() != ""
    has_phone = customer.phone is not None and customer.phone.strip() != ""
    return has_name and has_phone


_ALLOWED_PHONE_CHARS = re.compile(r"^[\d+\-\s()]+$")


def is_valid_phone_format(raw: str) -> bool:
    text = raw.strip()
    if not text:
        return False
    if not _ALLOWED_PHONE_CHARS.match(text):
        return False
    digits = re.sub(r"\D", "", text)
    return 7 <= len(digits) <= 15


def merge_customer(customer: CustomerState, nlu_result: NluResult) -> CustomerState:
    updated = customer.model_copy(deep=True)
    updated.phone_format_invalid = False
    for entity_key, attr in (("customer_name", "name"), ("phone", "phone")):
        entity = nlu_result.entities.get(entity_key)
        if entity is None:
            continue
        value = _entity_value(entity)
        if value is None:
            continue
        if attr == "phone" and not is_valid_phone_format(value):
            updated.phone_format_invalid = True
            continue
        setattr(updated, attr, value)
    return updated


def offered_slots_from_action_result(result_summary: object) -> list[str] | None:
    if not isinstance(result_summary, list):
        return None

    offered: list[str] = []
    for slot in result_summary:
        if not isinstance(slot, dict):
            continue
        slot_id = slot.get("slot_id")
        if slot_id is not None:
            offered.append(str(slot_id))
            continue
        date = slot.get("date", "")
        time = slot.get("time", "")
        staff = slot.get("staff", "")
        offered.append(f"{date}_{time}_{staff}".strip("_"))

    return offered if offered else None


def ambiguous_services_from_action_result(
    result_summary: object,
) -> list[dict[str, str]] | None:
    if not isinstance(result_summary, dict):
        return None
    raw = result_summary.get("ambiguous_services")
    if not isinstance(raw, list) or not raw:
        return None
    offered: list[dict[str, str]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()
        if not name:
            continue
        offered.append(
            {
                "id": str(item.get("id") or ""),
                "name": name,
                "price_text": str(item.get("price_text") or ""),
            }
        )
    return offered if offered else None


def reset_for_new_task(
    state: StateSnapshot, *, keep_customer_info: bool = True
) -> StateSnapshot:
    """Return a fresh StateSnapshot for starting a new request,
    clearing everything specific to the just-finished flow."""
    if keep_customer_info:
        customer = state.customer.model_copy(
            update={
                "phone_confirmed": False,
                "phone_format_invalid": False,
            },
        )
    else:
        customer = CustomerState()

    return state.model_copy(
        update={
            "stage": StageEnum.START,
            "booking": BookingState(),
            "customer": customer,
            "selected_slot_id": None,
            "offered_slots": [],
            "offered_cancel_bookings": [],
            "offered_services": [],
            "pending_cancel_booking_id": None,
            "pending_cancel_customer_name": None,
            "cancel_name_retry_used": False,
        },
    )


def clear_offered_slot_selection(state: StateSnapshot) -> StateSnapshot:
    return state.model_copy(update={"offered_slots": [], "selected_slot_id": None})


def clear_offered_cancel_bookings(state: StateSnapshot) -> StateSnapshot:
    return state.model_copy(update={"offered_cancel_bookings": []})


def clear_offered_services(state: StateSnapshot) -> StateSnapshot:
    return state.model_copy(update={"offered_services": []})


def parse_offered_slot_id(slot_id: str) -> tuple[str, str, str]:
    parts = slot_id.rsplit("_", 2)
    if len(parts) != 3:
        return "", "", ""
    return parts[0], parts[1], parts[2]


def _normalize_time_for_match(value: str) -> str:
    text = value.strip()
    if not text:
        return ""
    if len(text) >= 5 and text[2] == ":":
        return text[:5]
    return text.lower()


def _slot_time(slot_id: str) -> str:
    _, time, _ = parse_offered_slot_id(slot_id)
    return _normalize_time_for_match(time)


def _ordinal_index(utterance: str) -> int | None:
    text = utterance.strip()
    if not text:
        return None
    patterns: list[tuple[re.Pattern[str], int]] = [
        (re.compile(r"\b(first|1st)\b", re.I), 0),
        (re.compile(r"\b(second|2nd|two)\b", re.I), 1),
        (re.compile(r"\b(third|3rd|three)\b", re.I), 2),
        (re.compile(r"\b(fourth|4th|four)\b", re.I), 3),
        # After multi-word ordinals so "second one" does not match plain "one".
        (re.compile(r"\bone\b", re.I), 0),
    ]
    for pattern, index in patterns:
        if pattern.search(text):
            return index
    digit = re.search(r"(?:^|\s)(\d{1,2})(?:st|nd|rd|th)?\b", text, re.I)
    if digit:
        return int(digit.group(1)) - 1
    return None


def resolve_offered_slot_selection(
    offered_slots: list[str],
    nlu_result: NluResult,
    *,
    user_text: str = "",
) -> str | None:
    """Return selected slot_id from offered list, or None if no match."""
    if not offered_slots:
        return None

    utterance = user_text.strip()
    if not utterance:
        utterance = " ".join(
            entity.raw_text for entity in nlu_result.entities.values()
        ).strip()

    ordinal = _ordinal_index(utterance)
    if ordinal is not None and 0 <= ordinal < len(offered_slots):
        return offered_slots[ordinal]

    time_entity = nlu_result.entities.get("time")
    if time_entity is not None:
        time_value = _entity_value(time_entity)
        if time_value is not None:
            normalized = _normalize_time_for_match(time_value)
            for slot_id in offered_slots:
                if _slot_time(slot_id) == normalized:
                    return slot_id

    return None


def _unique_dict_field_match(
    offered: list[dict[str, str]],
    field: str,
    needle: str,
    mode: OfferedDictMatchMode,
) -> dict[str, str] | None:
    """Return the unique matching offered dict, or None if zero/ambiguous."""
    if mode == "exact":
        matches = [
            item
            for item in offered
            if item.get(field, "").strip() == needle
        ]
        return matches[0] if len(matches) == 1 else None

    if mode == "substring":
        needle_l = needle.lower()
        matches = [
            item
            for item in offered
            if needle_l in item.get(field, "").strip().lower()
        ]
        return matches[0] if len(matches) == 1 else None

    # name_cascade: exact → prefix → bidirectional partial (service selection).
    needle_l = needle.lower()
    exact_matches = [
        item
        for item in offered
        if item.get(field, "").strip().lower() == needle_l
    ]
    if len(exact_matches) == 1:
        return exact_matches[0]

    # Prefer prefix matches so "men's" does not also hit "women's haircut".
    prefix_matches = [
        item
        for item in offered
        if item.get(field, "").strip().lower().startswith(needle_l)
    ]
    if len(prefix_matches) == 1:
        return prefix_matches[0]

    partial_matches = [
        item
        for item in offered
        if needle_l in item.get(field, "").strip().lower()
        or item.get(field, "").strip().lower() in needle_l
    ]
    if len(partial_matches) == 1:
        return partial_matches[0]

    return None


def resolve_offered_dict_selection(
    offered: list[dict[str, str]],
    nlu_result: NluResult,
    *,
    user_text: str = "",
    text_matchers: list[tuple[str, str, OfferedDictMatchMode]],
    also_match_utterance: bool = False,
) -> dict[str, str] | None:
    """Resolve a selection from an offered list of dicts.

    text_matchers: (entity_key, candidate_field, match_mode) tried in order.
    Each matcher is accepted only when it uniquely matches one candidate.
    When also_match_utterance is True (service selection), entity needles and
    the utterance are tried against the cascade matchers in that order.
    """
    if not offered:
        return None

    utterance = user_text.strip()
    if not utterance:
        utterance = " ".join(
            entity.raw_text for entity in nlu_result.entities.values()
        ).strip()

    ordinal = _ordinal_index(utterance)
    if ordinal is not None and 0 <= ordinal < len(offered):
        return offered[ordinal]

    if also_match_utterance:
        needles: list[str] = []
        for entity_key, _field, _mode in text_matchers:
            entity = nlu_result.entities.get(entity_key)
            if entity is None:
                continue
            value = _entity_value(entity)
            if value is not None and value.strip():
                needles.append(value.strip().lower())
        if utterance:
            needles.append(utterance.lower())

        for needle in needles:
            for _entity_key, field, mode in text_matchers:
                matched = _unique_dict_field_match(offered, field, needle, mode)
                if matched is not None:
                    return matched
        return None

    for entity_key, field, mode in text_matchers:
        entity = nlu_result.entities.get(entity_key)
        if entity is None:
            continue
        value = _entity_value(entity)
        if value is None:
            continue
        if mode == "exact":
            needle = value.strip()
        else:
            needle = value.strip().lower()
        matched = _unique_dict_field_match(offered, field, needle, mode)
        if matched is not None:
            return matched

    return None


def resolve_offered_cancel_booking_selection(
    offered_bookings: list[dict[str, str]],
    nlu_result: NluResult,
    *,
    user_text: str = "",
) -> dict[str, str] | None:
    """Return selected cancel booking dict, or None if no match."""
    return resolve_offered_dict_selection(
        offered_bookings,
        nlu_result,
        user_text=user_text,
        text_matchers=[
            ("date", "date", "exact"),
            ("service", "service", "substring"),
        ],
    )


def resolve_offered_service_selection(
    offered_services: list[dict[str, str]],
    nlu_result: NluResult,
    *,
    user_text: str = "",
) -> dict[str, str] | None:
    """Return selected offered service dict, or None if no match."""
    return resolve_offered_dict_selection(
        offered_services,
        nlu_result,
        user_text=user_text,
        text_matchers=[("service", "name", "name_cascade")],
        also_match_utterance=True,
    )


def booking_from_offered_slot_id(slot_id: str, booking: BookingState) -> BookingState:
    date, time, staff = parse_offered_slot_id(slot_id)
    updated = booking.model_copy(deep=True)
    if date:
        updated.date = date
    if time:
        updated.time = time
    if staff:
        updated.staff = staff
    return updated


def clear_booking_field_on_state(
    state: StateSnapshot,
    field: InvalidBookingField,
) -> StateSnapshot:
    booking = state.booking.model_copy(deep=True)
    setattr(booking, field, None)
    if field == "service":
        booking.confirmed_service_name = None
    if field == "date":
        # Time is only meaningful for a specific date.
        booking.time = None
    updates: dict = {"booking": booking}
    if field in ("date", "time", "service"):
        updates["selected_slot_id"] = None
    return state.model_copy(update=updates)


def needs_service_validation(booking: BookingState) -> bool:
    """True when a service is set but not yet catalog-confirmed (or changed)."""
    if not has_service(booking):
        return False
    return booking.service != booking.confirmed_service_name
