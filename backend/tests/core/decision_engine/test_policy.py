"""Slot selection within the booking decision policy."""

from app.core.decision_engine import messages
from app.core.decision_engine.policy import DecisionPolicy
from app.core.session_manager.context import SessionContext
from app.schemas.action import ActionCommand, ActionErrorCode, ActionSummary
from app.schemas.decision import DecisionType
from app.schemas.enums.action import ActionEnum
from app.schemas.enums.intent import IntentEnum
from app.schemas.enums.stage import StageEnum
from app.schemas.nlu import EntityValue, NluResult
from app.schemas.state import BookingState, CustomerState, StateSnapshot


def _offering_context() -> SessionContext:
    return SessionContext(
        session_id="test-session",
        tenant_id=None,
        turn_index=2,
        state=StateSnapshot(
            stage=StageEnum.OFFERING_SLOTS,
            booking=BookingState(
                service="Haircut",
                confirmed_service_name="Haircut",
                date="2026-08-05",
                time="14:00",
            ),
            customer=CustomerState(),
            offered_slots=[
                "2026-08-05_14:00_Jane",
                "2026-08-05_15:30_Bob",
            ],
        ),
    )


def _book_nlu(**entities: EntityValue) -> NluResult:
    return NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities=dict(entities),
    )


def _fresh_context() -> SessionContext:
    return SessionContext(
        session_id="test-session",
        tenant_id=None,
        turn_index=1,
        state=StateSnapshot(
            stage=StageEnum.START,
            booking=BookingState(),
            customer=CustomerState(),
            offered_slots=[],
        ),
    )


def _info_intent_nlu(intent: IntentEnum) -> NluResult:
    return NluResult(intent=intent, confidence=1.0, entities={})


def test_greeting_intent_returns_greeting_prompt():
    policy = DecisionPolicy()
    nlu = NluResult(
        intent=IntentEnum.GREETING,
        confidence=1.0,
        entities={},
    )
    decision = policy.decide(_fresh_context(), nlu)

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.had_action is False
    assert decision.response_prompt == messages.greeting_prompt()
    assert decision.response_prompt


def test_confirming_ignores_misclassified_greeting():
    """NLU must not override phone confirmation when user confirms with yes."""
    policy = DecisionPolicy()
    nlu = NluResult(
        intent=IntentEnum.GREETING,
        confidence=1.0,
        entities={
            "confirmation": EntityValue(
                raw_text="yes",
                resolved="yes",
                confidence=1.0,
            ),
        },
    )
    decision = policy.decide(
        _confirming_phone_context(),
        nlu,
        user_text="yes",
    )

    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.CONFIRM_BOOKING
    assert decision.set_phone_confirmed is True


def test_change_appointment_intent_returns_not_supported_prompt():
    policy = DecisionPolicy()
    nlu = NluResult(
        intent=IntentEnum.CHANGE_APPOINTMENT,
        confidence=1.0,
        entities={},
    )
    decision = policy.decide(_fresh_context(), nlu)

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.had_action is False
    assert decision.response_prompt == messages.change_not_supported_prompt()
    assert decision.response_prompt


def test_ask_service_intent_returns_dedicated_info_message():
    policy = DecisionPolicy()
    decision = policy.decide(_fresh_context(), _info_intent_nlu(IntentEnum.ASK_SERVICE))

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.response_prompt == messages.message_for_info_intent(IntentEnum.ASK_SERVICE)
    assert decision.response_prompt != messages.fallback_prompt()


def test_ask_price_intent_returns_dedicated_info_message():
    policy = DecisionPolicy()
    decision = policy.decide(_fresh_context(), _info_intent_nlu(IntentEnum.ASK_PRICE))

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.response_prompt == messages.ask_price_which_service_prompt()
    assert decision.response_prompt != messages.fallback_prompt()


def test_ask_price_intent_with_service_looks_up_price():
    policy = DecisionPolicy()
    context = SessionContext(
        session_id="test-session",
        tenant_id="tenant-1",
        turn_index=1,
        state=StateSnapshot(
            stage=StageEnum.START,
            booking=BookingState(),
            customer=CustomerState(),
            offered_slots=[],
        ),
    )
    nlu = NluResult(
        intent=IntentEnum.ASK_PRICE,
        confidence=1.0,
        entities={
            "service": EntityValue(
                raw_text="Balayage",
                resolved="Balayage",
                confidence=1.0,
            )
        },
    )
    decision = policy.decide(context, nlu)

    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert (
        decision.action_command.command_type == ActionEnum.LOOKUP_SERVICE_PRICE
    )


def test_resolve_lookup_service_price_includes_consultation_copy():
    policy = DecisionPolicy()
    context = SessionContext(
        session_id="test-session",
        tenant_id="tenant-1",
        turn_index=1,
        state=StateSnapshot(
            stage=StageEnum.START,
            booking=BookingState(service="Balayage"),
            customer=CustomerState(),
            offered_slots=[],
        ),
    )
    command = ActionCommand(command_type=ActionEnum.LOOKUP_SERVICE_PRICE)
    result = ActionSummary(
        command_type=ActionEnum.LOOKUP_SERVICE_PRICE,
        input={},
        success=True,
        result_summary={
            "service": "Balayage",
            "price_text": (
                "priced after a consultation, since it depends on your hair"
            ),
            "duration_minutes": "90",
        },
        duration_ms=5,
        error=None,
    )
    decision = policy.resolve(context, command, result)

    assert decision.response_prompt is not None
    assert "consultation" in decision.response_prompt.lower()
    assert "Balayage" in decision.response_prompt
    assert decision.response_prompt == messages.message_for_service_price(
        "Balayage",
        "priced after a consultation, since it depends on your hair",
    )

def test_ask_hours_intent_returns_dedicated_info_message():
    policy = DecisionPolicy()
    decision = policy.decide(_fresh_context(), _info_intent_nlu(IntentEnum.ASK_HOURS))

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.response_prompt == messages.message_for_info_intent(IntentEnum.ASK_HOURS)
    assert decision.response_prompt != messages.fallback_prompt()


def test_ask_location_intent_returns_dedicated_info_message():
    policy = DecisionPolicy()
    decision = policy.decide(_fresh_context(), _info_intent_nlu(IntentEnum.ASK_LOCATION))

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.response_prompt == messages.message_for_info_intent(IntentEnum.ASK_LOCATION)
    assert decision.response_prompt != messages.fallback_prompt()


def test_slot_selection_by_matching_time_entity():
    policy = DecisionPolicy()
    nlu = _book_nlu(
        time=EntityValue(raw_text="3:30 PM", resolved="15:30", confidence=1.0),
    )
    decision = policy.decide(_offering_context(), nlu)

    assert decision.selected_slot_id == "2026-08-05_15:30_Bob"
    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert "name" in (decision.response_prompt or "").lower()


def test_slot_selection_reselect_when_no_match():
    policy = DecisionPolicy()
    nlu = _book_nlu(
        time=EntityValue(raw_text="noon", resolved="12:00", confidence=1.0),
    )
    decision = policy.decide(_offering_context(), nlu)

    assert decision.selected_slot_id is None
    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.next_stage == StageEnum.OFFERING_SLOTS
    prompt = decision.response_prompt or ""
    assert "didn't catch" in prompt.lower()
    assert "2026-08-05_14:00_Jane" not in prompt
    assert "14:00" in prompt


def test_slot_selection_by_ordinal_then_create_booking_next_turn():
    policy = DecisionPolicy()
    select_decision = policy.decide(
        _offering_context(),
        _book_nlu(),
        user_text="the first one",
    )
    assert select_decision.selected_slot_id == "2026-08-05_14:00_Jane"

    context = _offering_context()
    context.state.selected_slot_id = select_decision.selected_slot_id
    context.state.booking = BookingState(
        service="Haircut",
        confirmed_service_name="Haircut",
        date="2026-08-05",
        time="14:00",
        staff="Jane",
    )
    context.state.customer.name = "Alex"
    context.state.customer.phone = "555-0100"
    context.state.customer.phone_confirmed = True

    book_decision = policy.decide(context, _book_nlu())
    assert book_decision.decision_type == DecisionType.EXECUTE_ACTION
    assert book_decision.action_command is not None
    assert book_decision.action_command.command_type == ActionEnum.CONFIRM_BOOKING


def _confirming_phone_context() -> SessionContext:
    return SessionContext(
        session_id="test-session",
        tenant_id=None,
        turn_index=5,
        state=StateSnapshot(
            stage=StageEnum.CONFIRMING,
            booking=BookingState(
                service="Haircut",
                confirmed_service_name="Haircut",
                date="2026-08-05",
                time="14:00",
                staff="Jane",
            ),
            customer=CustomerState(phone="555-0100", phone_confirmed=False, name="Alex"),
            offered_slots=["2026-08-05_14:00_Jane"],
            selected_slot_id="2026-08-05_14:00_Jane",
        ),
    )


def test_confirming_ignores_misclassified_transfer_human_without_keywords():
    """NLU confidence must not override phone confirmation when text has no human cue."""
    policy = DecisionPolicy()
    nlu = NluResult(
        intent=IntentEnum.TRANSFER_HUMAN,
        confidence=1.0,
        entities={
            "confirmation": EntityValue(
                raw_text="yes",
                resolved="yes",
                confidence=1.0,
            ),
        },
    )
    decision = policy.decide(
        _confirming_phone_context(),
        nlu,
        user_text="yes",
    )

    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.CONFIRM_BOOKING
    assert decision.set_phone_confirmed is True


def test_confirming_honors_explicit_human_request_despite_nlu():
    policy = DecisionPolicy()
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={},
    )
    decision = policy.decide(
        _confirming_phone_context(),
        nlu,
        user_text="I want to talk to a human",
    )

    assert decision.decision_type == DecisionType.END
    assert decision.next_stage == StageEnum.COMPLETED
    assert decision.next_state is not None


def test_offering_slots_ignores_misclassified_transfer_human_without_keywords():
    policy = DecisionPolicy()
    nlu = NluResult(
        intent=IntentEnum.TRANSFER_HUMAN,
        confidence=1.0,
        entities={},
    )
    decision = policy.decide(
        _offering_context(),
        nlu,
        user_text="the first one",
    )

    assert decision.selected_slot_id == "2026-08-05_14:00_Jane"
    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.next_stage == StageEnum.CONFIRMING


def test_offering_slots_honors_explicit_human_request_despite_nlu():
    policy = DecisionPolicy()
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={},
    )
    decision = policy.decide(
        _offering_context(),
        nlu,
        user_text="Please connect me to an agent",
    )

    assert decision.decision_type == DecisionType.END
    assert decision.next_stage == StageEnum.COMPLETED
    assert decision.next_state is not None


def _slot_ready_with_selection() -> SessionContext:
    return SessionContext(
        session_id="test-session",
        tenant_id=None,
        turn_index=4,
        state=StateSnapshot(
            stage=StageEnum.CONFIRMING,
            booking=BookingState(
                service="Haircut",
                confirmed_service_name="Haircut",
                date="2026-08-05",
                time="14:00",
                staff="Jane",
            ),
            customer=CustomerState(name="Alex"),
            offered_slots=["2026-08-05_14:00_Jane"],
            selected_slot_id="2026-08-05_14:00_Jane",
        ),
    )


def test_invalid_phone_on_ask_reprompts_without_create_booking():
    policy = DecisionPolicy()
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "phone": EntityValue(raw_text="abc", resolved="abc", confidence=1.0),
        },
    )
    decision = policy.decide(_slot_ready_with_selection(), nlu)

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.next_stage == StageEnum.CONFIRMING
    assert "valid" in (decision.response_prompt or "").lower()


def test_valid_phone_after_ask_moves_to_confirm():
    policy = DecisionPolicy()
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "phone": EntityValue(
                raw_text="010-1234-5678",
                resolved="010-1234-5678",
                confidence=1.0,
            ),
        },
    )
    decision = policy.decide(_slot_ready_with_selection(), nlu)

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert "010-1234-5678" in (decision.response_prompt or "")


def test_phone_before_name_prompts_ask_name():
    policy = DecisionPolicy()
    context = _slot_ready_with_selection()
    context.state.customer = CustomerState()
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "phone": EntityValue(
                raw_text="010-1234-5678",
                resolved="010-1234-5678",
                confidence=1.0,
            ),
        },
    )
    decision = policy.decide(context, nlu)

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert "name" in (decision.response_prompt or "").lower()


def test_ambiguous_phone_confirmation_reprompts_without_create_booking():
    policy = DecisionPolicy()
    context = _confirming_phone_context()
    context.state.customer.name = "Alex"
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={},
    )
    decision = policy.decide(context, nlu, user_text="umm...")

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.next_stage == StageEnum.CONFIRMING
    assert decision.set_phone_confirmed is not True
    prompt = (decision.response_prompt or "").lower()
    assert "yes" in prompt and "no" in prompt


def test_invalid_phone_correction_on_confirm_reprompts():
    policy = DecisionPolicy()
    context = _confirming_phone_context()
    context.state.customer.name = "Alex"
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "phone": EntityValue(raw_text="123", resolved="123", confidence=1.0),
        },
    )
    decision = policy.decide(context, nlu)

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.set_phone_confirmed is not True
    assert "valid" in (decision.response_prompt or "").lower()


def test_valid_international_phone_correction_creates_booking():
    policy = DecisionPolicy()
    context = _confirming_phone_context()
    context.state.customer.name = "Alex"
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "phone": EntityValue(
                raw_text="+1 555 123 4567",
                resolved="+1 555 123 4567",
                confidence=1.0,
            ),
        },
    )
    decision = policy.decide(context, nlu)

    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.CONFIRM_BOOKING
    assert decision.set_phone_confirmed is True


def _cancel_ready_context(
    *,
    phone_confirmed: bool = True,
    pending_name: str | None = "John Smith",
    pending_booking_id: str = "bk-99",
) -> SessionContext:
    return SessionContext(
        session_id="test-session",
        tenant_id="tenant-1",
        turn_index=3,
        state=StateSnapshot(
            stage=StageEnum.CONFIRMING,
            booking=BookingState(service="Haircut", date="2026-08-05"),
            customer=CustomerState(phone="555-0100", phone_confirmed=phone_confirmed),
            offered_slots=[],
            pending_cancel_booking_id=pending_booking_id,
            pending_cancel_customer_name=pending_name,
        ),
    )


def _cancel_intent_nlu(**entities: EntityValue) -> NluResult:
    return NluResult(
        intent=IntentEnum.CANCEL_APPOINTMENT,
        confidence=1.0,
        entities=dict(entities),
    )


def test_cancel_flow_finds_booking_before_cancel_not_immediate_delete():
    policy = DecisionPolicy()
    context = SessionContext(
        session_id="test-session",
        tenant_id="tenant-1",
        turn_index=2,
        state=StateSnapshot(
            stage=StageEnum.CONFIRMING,
            booking=BookingState(),
            customer=CustomerState(phone="555-0100", phone_confirmed=True),
            offered_slots=[],
        ),
    )
    decision = policy.decide(context, _cancel_intent_nlu())

    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.FIND_CANCELABLE_BOOKING
    assert decision.action_command.command_type != ActionEnum.CANCEL_BOOKING


def test_cancel_flow_phone_confirmed_alone_triggers_lookup():
    policy = DecisionPolicy()
    context = SessionContext(
        session_id="test-session",
        tenant_id="tenant-1",
        turn_index=2,
        state=StateSnapshot(
            stage=StageEnum.START,
            booking=BookingState(),
            customer=CustomerState(phone="555-0100", phone_confirmed=True),
            offered_slots=[],
        ),
    )
    decision = policy.decide(context, _cancel_intent_nlu())

    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.FIND_CANCELABLE_BOOKING
    prompt = (decision.response_prompt or "").lower()
    assert "service" not in prompt
    assert "date" not in prompt


def test_resolve_find_cancel_shows_confirm_prompt_not_cancelled_message():
    policy = DecisionPolicy()
    context = _cancel_ready_context(pending_name="John Smith")
    command = ActionCommand(command_type=ActionEnum.FIND_CANCELABLE_BOOKING)
    result = ActionSummary(
        command_type=ActionEnum.FIND_CANCELABLE_BOOKING,
        input={},
        success=True,
        result_summary={
            "bookings": [
                {
                    "booking_id": "bk-99",
                    "service": "Haircut",
                    "date": "2026-08-05",
                    "time": "14:00",
                }
            ],
            "customer": {"id": "c1", "name": "John Smith", "phone": "555-0100"},
        },
        duration_ms=1,
    )
    decision = policy.resolve(context, command, result)

    assert decision.next_stage == StageEnum.CONFIRM_CANCEL
    assert decision.had_action is True
    assert decision.pending_cancel_booking_id == "bk-99"
    assert decision.selected_cancel_booking is not None
    assert decision.selected_cancel_booking["booking_id"] == "bk-99"
    prompt = decision.response_prompt or ""
    assert "cancel" in prompt.lower()
    assert "Haircut" in prompt
    assert "cancelled" not in prompt.lower()


def test_resolve_find_cancel_zero_bookings_asks_to_reenter_phone():
    policy = DecisionPolicy()
    context = _cancel_ready_context(pending_name="John Smith")
    command = ActionCommand(command_type=ActionEnum.FIND_CANCELABLE_BOOKING)
    result = ActionSummary(
        command_type=ActionEnum.FIND_CANCELABLE_BOOKING,
        input={},
        success=True,
        result_summary={
            "bookings": [],
            "customer": {"id": "c1", "name": "John Smith", "phone": "555-0100"},
        },
        duration_ms=1,
    )
    decision = policy.resolve(context, command, result)

    assert decision.next_stage == StageEnum.CONFIRMING_CANCEL
    assert decision.clear_customer_phone is True
    assert decision.clear_pending_cancel is True
    prompt = (decision.response_prompt or "").lower()
    assert "couldn't find" in prompt
    assert "number" in prompt


def test_resolve_find_cancel_multiple_bookings_asks_to_select():
    policy = DecisionPolicy()
    context = _cancel_ready_context(pending_name="John Smith")
    command = ActionCommand(command_type=ActionEnum.FIND_CANCELABLE_BOOKING)
    bookings = [
        {
            "booking_id": "bk-1",
            "service": "Haircut",
            "date": "2026-08-05",
            "time": "14:00",
        },
        {
            "booking_id": "bk-2",
            "service": "Perm",
            "date": "2026-08-10",
            "time": "11:00",
        },
    ]
    result = ActionSummary(
        command_type=ActionEnum.FIND_CANCELABLE_BOOKING,
        input={},
        success=True,
        result_summary={
            "bookings": bookings,
            "customer": {"id": "c1", "name": "John Smith", "phone": "555-0100"},
        },
        duration_ms=1,
    )
    decision = policy.resolve(context, command, result)

    assert decision.next_stage == StageEnum.CONFIRM_CANCEL_SELECT
    assert decision.offered_cancel_bookings == bookings
    prompt = decision.response_prompt or ""
    assert "1) Haircut on Aug 5" in prompt
    assert "2) Perm on Aug 10" in prompt


def test_confirm_cancel_select_ordinal_leads_to_confirm_cancel():
    policy = DecisionPolicy()
    bookings = [
        {
            "booking_id": "bk-1",
            "service": "Haircut",
            "date": "2026-08-05",
            "time": "14:00",
        },
        {
            "booking_id": "bk-2",
            "service": "Perm",
            "date": "2026-08-10",
            "time": "11:00",
        },
    ]
    context = _cancel_ready_context(pending_name="John Smith", pending_booking_id="")
    context.state.stage = StageEnum.CONFIRM_CANCEL_SELECT
    context.state.offered_cancel_bookings = bookings
    decision = policy.decide(
        context,
        _cancel_intent_nlu(),
        user_text="the first one",
    )

    assert decision.next_stage == StageEnum.CONFIRM_CANCEL
    assert decision.pending_cancel_booking_id == "bk-1"
    assert decision.selected_cancel_booking is not None
    assert decision.selected_cancel_booking["booking_id"] == "bk-1"
    assert decision.clear_offered_cancel_bookings is True
    prompt = decision.response_prompt or ""
    assert "Haircut" in prompt
    assert "2026-08-05" in prompt


def test_confirm_cancel_select_by_service_leads_to_confirm_cancel():
    policy = DecisionPolicy()
    bookings = [
        {
            "booking_id": "bk-1",
            "service": "Haircut",
            "date": "2026-08-05",
            "time": "14:00",
        },
        {
            "booking_id": "bk-2",
            "service": "Perm",
            "date": "2026-08-10",
            "time": "11:00",
        },
    ]
    context = _cancel_ready_context(pending_name="John Smith", pending_booking_id="")
    context.state.stage = StageEnum.CONFIRM_CANCEL_SELECT
    context.state.offered_cancel_bookings = bookings
    nlu = _cancel_intent_nlu(
        service=EntityValue(raw_text="Perm", resolved="Perm", confidence=1.0),
    )
    decision = policy.decide(context, nlu, user_text="the Perm")

    assert decision.next_stage == StageEnum.CONFIRM_CANCEL
    assert decision.pending_cancel_booking_id == "bk-2"
    assert decision.selected_cancel_booking is not None
    assert decision.selected_cancel_booking["service"] == "Perm"


def test_confirm_cancel_yes_leads_to_name_verification_prompt():
    policy = DecisionPolicy()
    context = _cancel_ready_context(pending_name="John Smith")
    context.state.stage = StageEnum.CONFIRM_CANCEL
    nlu = NluResult(
        intent=IntentEnum.CANCEL_APPOINTMENT,
        confidence=1.0,
        entities={
            "confirmation": EntityValue(raw_text="yes", resolved="yes", confidence=1.0),
        },
    )
    decision = policy.decide(context, nlu, user_text="yes")

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.next_stage == StageEnum.CONFIRM_CANCEL_NAME
    assert "name" in (decision.response_prompt or "").lower()


def test_confirm_cancel_yes_with_matching_name_executes_cancel():
    policy = DecisionPolicy()
    context = _cancel_ready_context(pending_name="John Smith")
    context.state.stage = StageEnum.CONFIRM_CANCEL_NAME
    nlu = NluResult(
        intent=IntentEnum.CANCEL_APPOINTMENT,
        confidence=1.0,
        entities={
            "customer_name": EntityValue(
                raw_text="John",
                resolved="John",
                confidence=1.0,
            ),
        },
    )
    decision = policy.decide(context, nlu, user_text="John")

    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.CANCEL_BOOKING


def test_names_roughly_match_partial_john_vs_john_smith():
    from app.core.decision_engine.conditions import names_roughly_match

    assert names_roughly_match("John", "John Smith") is True


def test_confirm_cancel_name_mismatch_retries_then_transfers():
    policy = DecisionPolicy()
    context = _cancel_ready_context(pending_name="John Smith")
    context.state.stage = StageEnum.CONFIRM_CANCEL_NAME
    wrong_nlu = NluResult(
        intent=IntentEnum.CANCEL_APPOINTMENT,
        confidence=1.0,
        entities={
            "customer_name": EntityValue(
                raw_text="Alice",
                resolved="Alice",
                confidence=1.0,
            ),
        },
    )
    retry_decision = policy.decide(context, wrong_nlu, user_text="Alice")
    assert retry_decision.action_command is None
    assert retry_decision.cancel_name_retry_used is True
    assert "one more time" in (retry_decision.response_prompt or "").lower()

    context.state.cancel_name_retry_used = True
    transfer_decision = policy.decide(context, wrong_nlu, user_text="Alice")
    assert transfer_decision.decision_type == DecisionType.EXECUTE_ACTION
    assert transfer_decision.action_command is not None
    assert transfer_decision.action_command.command_type == ActionEnum.TRANSFER_AGENT
    assert transfer_decision.next_stage == StageEnum.TRANSFERRED
    assert transfer_decision.next_state is not None
    prompt = transfer_decision.response_prompt or ""
    assert "alice" not in prompt.lower()
    assert "connect" in prompt.lower()


def test_confirm_cancel_skips_name_when_stored_name_missing():
    policy = DecisionPolicy()
    context = _cancel_ready_context(pending_name=None)
    context.state.pending_cancel_customer_name = None
    context.state.stage = StageEnum.CONFIRM_CANCEL
    nlu = NluResult(
        intent=IntentEnum.CANCEL_APPOINTMENT,
        confidence=1.0,
        entities={
            "confirmation": EntityValue(raw_text="yes", resolved="yes", confidence=1.0),
        },
    )
    decision = policy.decide(context, nlu, user_text="yes")

    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.CANCEL_BOOKING


def test_confirm_cancel_no_aborts_without_cancel_action():
    policy = DecisionPolicy()
    context = _cancel_ready_context()
    context.state.stage = StageEnum.CONFIRM_CANCEL
    nlu = NluResult(
        intent=IntentEnum.CANCEL_APPOINTMENT,
        confidence=1.0,
        entities={
            "confirmation": EntityValue(raw_text="no", resolved="no", confidence=1.0),
        },
    )
    decision = policy.decide(context, nlu, user_text="no")

    assert decision.action_command is None
    assert decision.clear_pending_cancel is True
    assert decision.next_stage == StageEnum.COMPLETED
    assert "won't cancel" in (decision.response_prompt or "").lower()


def _booking_then_cancel_phone_confirm_context() -> SessionContext:
    """Stale selected_slot_id from a prior booking attempt (regression fixture)."""
    return SessionContext(
        session_id="test-session",
        tenant_id="tenant-1",
        turn_index=6,
        state=StateSnapshot(
            stage=StageEnum.CONFIRMING_CANCEL,
            booking=BookingState(
                service="Haircut",
                date="2026-08-05",
                time="14:00",
                staff="Jane",
            ),
            customer=CustomerState(phone="555-0100", phone_confirmed=False),
            offered_slots=["2026-08-05_14:00_Jane"],
            selected_slot_id="2026-08-05_14:00_Jane",
        ),
    )


def test_cancel_phone_confirm_after_slot_selection_routes_to_find_not_create():
    """Phone yes in cancel flow must not CREATE_BOOKING when selected_slot_id remains."""
    policy = DecisionPolicy()
    nlu = NluResult(
        intent=IntentEnum.CANCEL_APPOINTMENT,
        confidence=1.0,
        entities={
            "confirmation": EntityValue(raw_text="yes", resolved="yes", confidence=1.0),
        },
    )
    decision = policy.decide(
        _booking_then_cancel_phone_confirm_context(),
        nlu,
        user_text="yes",
    )

    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.FIND_CANCELABLE_BOOKING
    assert decision.action_command.command_type != ActionEnum.CREATE_BOOKING
    assert decision.set_phone_confirmed is True


def test_booking_phone_confirm_still_previews_with_stale_slot_id_on_session():
    """Booking flow phone confirmation must CONFIRM_BOOKING at CONFIRMING stage."""
    policy = DecisionPolicy()
    context = _confirming_phone_context()
    context.state.selected_slot_id = "2026-08-05_14:00_Jane"
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "confirmation": EntityValue(raw_text="yes", resolved="yes", confidence=1.0),
        },
    )
    decision = policy.decide(context, nlu, user_text="yes")

    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.CONFIRM_BOOKING
    assert decision.set_phone_confirmed is True


def test_cancel_flow_entry_clears_stale_slot_selection():
    policy = DecisionPolicy()
    context = SessionContext(
        session_id="test-session",
        tenant_id="tenant-1",
        turn_index=3,
        state=StateSnapshot(
            stage=StageEnum.OFFERING_SLOTS,
            booking=BookingState(service="Haircut", date="2026-08-05"),
            customer=CustomerState(),
            offered_slots=["2026-08-05_14:00_Jane"],
            selected_slot_id="2026-08-05_14:00_Jane",
        ),
    )
    decision = policy.decide(context, _cancel_intent_nlu())

    assert decision.clear_offered_slots is True
    assert decision.next_stage == StageEnum.CONFIRMING_CANCEL
    assert decision.action_command is None
    assert "phone" in (decision.response_prompt or "").lower()


def _assert_reset_for_new_task_state(
    reset_state: StateSnapshot,
    *,
    expected_stage: StageEnum = StageEnum.COMPLETED,
    expected_name: str | None = None,
    expected_phone: str | None = None,
) -> None:
    assert reset_state.stage == expected_stage
    assert reset_state.booking.service is None
    assert reset_state.booking.date is None
    assert reset_state.booking.time is None
    assert reset_state.booking.staff is None
    assert reset_state.selected_slot_id is None
    assert reset_state.offered_slots == []
    assert reset_state.customer.phone_confirmed is False
    assert reset_state.customer.phone_format_invalid is False
    assert reset_state.customer.name == expected_name
    assert reset_state.customer.phone == expected_phone


def test_resolve_create_booking_resets_state_for_next_task():
    policy = DecisionPolicy()
    context = _confirming_phone_context()
    context.state.customer.name = "Alex"
    context.state.customer.phone_confirmed = True
    command = ActionCommand(command_type=ActionEnum.CREATE_BOOKING)
    result = ActionSummary(
        command_type=ActionEnum.CREATE_BOOKING,
        input={},
        success=True,
        result_summary={
            "booking_id": "bk-1",
            "service": "Haircut",
            "price_text": "$30",
            "date": "2026-08-05",
            "time": "14:00",
        },
        duration_ms=1,
    )

    decision = policy.resolve(context, command, result)

    assert decision.next_state is not None
    assert decision.next_stage == StageEnum.COMPLETED
    assert decision.response_prompt == messages.booking_created_prompt(
        "Haircut",
        "$30",
        "2026-08-05",
        "14:00",
    )
    _assert_reset_for_new_task_state(
        decision.next_state,
        expected_stage=StageEnum.COMPLETED,
        expected_name="Alex",
        expected_phone="555-0100",
    )


def _offering_services_context(
    *,
    date: str | None = "2026-08-05",
    time: str | None = "14:00",
) -> SessionContext:
    return SessionContext(
        session_id="test-session",
        tenant_id=None,
        turn_index=2,
        state=StateSnapshot(
            stage=StageEnum.OFFERING_SERVICES,
            booking=BookingState(
                service="haircut",
                date=date,
                time=time,
            ),
            customer=CustomerState(),
            offered_slots=[],
            offered_services=[
                {"id": "1", "name": "Men's Haircut", "price_text": "$30"},
                {"id": "2", "name": "Women's Haircut", "price_text": "$60"},
            ],
        ),
    )


def test_resolve_search_slots_unavailable_returns_to_collecting_date():
    policy = DecisionPolicy()
    context = _fresh_context()
    context.state.booking = BookingState(
        service="Haircut",
        confirmed_service_name="Haircut",
        date="2026-08-10",
        time="10:00",
    )
    decision = policy.resolve(
        context,
        ActionCommand(command_type=ActionEnum.SEARCH_SLOTS),
        ActionSummary(
            command_type=ActionEnum.SEARCH_SLOTS,
            input={},
            success=False,
            result_summary=None,
            duration_ms=1,
            error="closed",
            error_code=ActionErrorCode.UNAVAILABLE,
        ),
    )

    assert decision.next_stage == StageEnum.COLLECTING_DATE
    assert decision.clear_booking_field == "date"
    assert decision.clear_offered_slots is True
    assert "closed" in (decision.response_prompt or "").lower()
    assert "recommend" in (decision.response_prompt or "").lower()


def test_resolve_search_slots_unavailable_time_offers_nearby_prompt():
    policy = DecisionPolicy()
    context = _fresh_context()
    context.state.booking = BookingState(
        service="Haircut",
        confirmed_service_name="Haircut",
        date="2026-08-05",
        time="14:00",
    )
    slots = [
        {"date": "2026-08-05", "time": "12:00", "staff": "Alex"},
        {"date": "2026-08-05", "time": "13:00", "staff": "Alex"},
        {"date": "2026-08-05", "time": "15:00", "staff": "Alex"},
    ]
    decision = policy.resolve(
        context,
        ActionCommand(command_type=ActionEnum.SEARCH_SLOTS),
        ActionSummary(
            command_type=ActionEnum.SEARCH_SLOTS,
            input={},
            success=True,
            result_summary=slots,
            duration_ms=1,
        ),
    )

    expected_offered = [
        "2026-08-05_12:00_Alex",
        "2026-08-05_13:00_Alex",
        "2026-08-05_15:00_Alex",
    ]
    assert decision.offered_slots == expected_offered
    assert decision.selected_slot_id is None
    assert decision.response_prompt == messages.offer_slots_prompt(expected_offered)
    assert "That time isn't available" in (decision.response_prompt or "")
    assert "next openings" not in (decision.response_prompt or "")
    spoken_count = (decision.response_prompt or "").count(") 2026-08-05 at ")
    assert spoken_count == len(expected_offered)


def test_resolve_search_slots_exact_match_asks_for_name():
    policy = DecisionPolicy()
    context = _fresh_context()
    context.state.booking = BookingState(
        service="Haircut",
        confirmed_service_name="Haircut",
        date="2026-08-05",
        time="14:00",
    )
    context.state.customer.phone = "+15551234567"
    decision = policy.resolve(
        context,
        ActionCommand(command_type=ActionEnum.SEARCH_SLOTS),
        ActionSummary(
            command_type=ActionEnum.SEARCH_SLOTS,
            input={},
            success=True,
            result_summary=[
                {"date": "2026-08-05", "time": "14:00", "staff": "Alex"},
            ],
            duration_ms=1,
        ),
    )

    assert decision.selected_slot_id == "2026-08-05_14:00_Alex"
    assert decision.offered_slots == []
    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.response_prompt == messages.ask_prompt(ActionEnum.ASK_NAME)


def test_resolve_search_slots_exact_match_queues_confirm_booking():
    policy = DecisionPolicy()
    context = _fresh_context()
    context.state.booking = BookingState(
        service="Haircut",
        confirmed_service_name="Haircut",
        date="2026-08-05",
        time="14:00",
    )
    context.state.customer.name = "Pat"
    context.state.customer.phone = "+15551234567"
    context.state.customer.phone_confirmed = True
    decision = policy.resolve(
        context,
        ActionCommand(command_type=ActionEnum.SEARCH_SLOTS),
        ActionSummary(
            command_type=ActionEnum.SEARCH_SLOTS,
            input={},
            success=True,
            result_summary=[
                {"date": "2026-08-05", "time": "14:00", "staff": "Alex"},
            ],
            duration_ms=1,
        ),
    )

    assert decision.selected_slot_id == "2026-08-05_14:00_Alex"
    assert decision.offered_slots == []
    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.CONFIRM_BOOKING


def test_resolve_search_slots_exact_match_confirms_caller_phone():
    policy = DecisionPolicy()
    context = _fresh_context()
    context.state.booking = BookingState(
        service="Haircut",
        confirmed_service_name="Haircut",
        date="2026-08-05",
        time="14:00",
    )
    context.state.customer.name = "Pat"
    context.state.customer.phone = "+15551234567"
    context.state.customer.phone_confirmed = False
    decision = policy.resolve(
        context,
        ActionCommand(command_type=ActionEnum.SEARCH_SLOTS),
        ActionSummary(
            command_type=ActionEnum.SEARCH_SLOTS,
            input={},
            success=True,
            result_summary=[
                {"date": "2026-08-05", "time": "14:00", "staff": "Alex"},
            ],
            duration_ms=1,
        ),
    )

    assert decision.selected_slot_id == "2026-08-05_14:00_Alex"
    assert decision.offered_slots == []
    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.response_prompt == messages.confirm_phone_prompt("+15551234567")


def test_resolve_recommend_slots_success_still_uses_recommend_prompt():
    policy = DecisionPolicy()
    context = _fresh_context()
    context.state.booking = BookingState(
        service="Haircut",
        confirmed_service_name="Haircut",
    )
    slots = [
        {"date": "2026-08-05", "time": "10:00", "staff": "Alex"},
        {"date": "2026-08-05", "time": "11:00", "staff": "Alex"},
    ]
    decision = policy.resolve(
        context,
        ActionCommand(command_type=ActionEnum.RECOMMEND_SLOTS),
        ActionSummary(
            command_type=ActionEnum.RECOMMEND_SLOTS,
            input={},
            success=True,
            result_summary=slots,
            duration_ms=1,
        ),
    )

    expected_offered = [
        "2026-08-05_10:00_Alex",
        "2026-08-05_11:00_Alex",
    ]
    assert decision.offered_slots == expected_offered
    assert decision.response_prompt == messages.recommend_slots_prompt(expected_offered)
    assert "Here are the next openings I found:" in (decision.response_prompt or "")
    assert "That time isn't available" not in (decision.response_prompt or "")


def test_recommend_request_triggers_recommend_slots_action():
    policy = DecisionPolicy()
    context = _fresh_context()
    context.state.booking = BookingState(
        service="Haircut",
        confirmed_service_name="Haircut",
    )
    context.state.conversation_history = [
        {
            "role": "assistant",
            "text": (
                "Looks like we're closed that day — would you like to try "
                "a different date, or should I recommend one?"
            ),
        }
    ]
    decision = policy.decide(
        context,
        _book_nlu(),
        user_text="yes, recommend one",
    )

    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.RECOMMEND_SLOTS


def test_resolve_search_slots_ambiguous_services_offers_selection():
    policy = DecisionPolicy()
    context = _fresh_context()
    context.state.booking = BookingState(
        service="haircut",
        date="2026-08-05",
        time="14:00",
    )
    command = ActionCommand(command_type=ActionEnum.SEARCH_SLOTS)
    result = ActionSummary(
        command_type=ActionEnum.SEARCH_SLOTS,
        input={},
        success=True,
        result_summary={
            "ambiguous_services": [
                {"id": "1", "name": "Men's Haircut", "price_text": "$30"},
                {"id": "2", "name": "Women's Haircut", "price_text": "$60"},
            ]
        },
        duration_ms=1,
    )

    decision = policy.resolve(context, command, result)

    assert decision.next_stage == StageEnum.OFFERING_SERVICES
    assert decision.offered_services is not None
    assert len(decision.offered_services) == 2
    assert "Men's Haircut" in (decision.response_prompt or "")
    assert "$30" in (decision.response_prompt or "")


def test_service_selection_by_ordinal_triggers_search_slots():
    policy = DecisionPolicy()
    decision = policy.decide(
        _offering_services_context(),
        _book_nlu(),
        user_text="the first one",
    )

    assert decision.set_booking_service == "Men's Haircut"
    assert decision.clear_offered_services is True
    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.SEARCH_SLOTS


def test_service_selection_by_name_triggers_search_slots():
    policy = DecisionPolicy()
    decision = policy.decide(
        _offering_services_context(),
        _book_nlu(
            service=EntityValue(
                raw_text="women's haircut",
                resolved="Women's Haircut",
                confidence=1.0,
            ),
        ),
    )

    assert decision.set_booking_service == "Women's Haircut"
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.SEARCH_SLOTS


def test_service_selection_reselect_when_no_match():
    policy = DecisionPolicy()
    decision = policy.decide(
        _offering_services_context(),
        _book_nlu(),
        user_text="color",
    )

    assert decision.set_booking_service is None
    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.next_stage == StageEnum.OFFERING_SERVICES
    assert "didn't catch" in (decision.response_prompt or "").lower()


def test_service_selection_without_datetime_asks_date():
    policy = DecisionPolicy()
    decision = policy.decide(
        _offering_services_context(date=None, time=None),
        _book_nlu(),
        user_text="the second one",
    )

    assert decision.set_booking_service == "Women's Haircut"
    assert decision.action_command is None
    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.next_stage == StageEnum.COLLECTING_DATE
    assert "date" in (decision.response_prompt or "").lower()


def test_resolve_lookup_price_ambiguous_services_offers_selection():
    policy = DecisionPolicy()
    context = _fresh_context()
    context.state.booking = BookingState(service="haircut")
    command = ActionCommand(command_type=ActionEnum.LOOKUP_SERVICE_PRICE)
    result = ActionSummary(
        command_type=ActionEnum.LOOKUP_SERVICE_PRICE,
        input={},
        success=True,
        result_summary={
            "ambiguous_services": [
                {"id": "1", "name": "Men's Haircut", "price_text": "$30"},
                {"id": "2", "name": "Women's Haircut", "price_text": "$60"},
            ]
        },
        duration_ms=1,
    )

    decision = policy.resolve(context, command, result)

    assert decision.next_stage == StageEnum.OFFERING_SERVICES
    assert decision.offered_services is not None
    assert "Just say the number or the name" in (decision.response_prompt or "")
    assert "1)" in (decision.response_prompt or "")
    assert "2)" in (decision.response_prompt or "")


def test_resolve_validate_service_unique_asks_date():
    policy = DecisionPolicy()
    context = _fresh_context()
    context.state.booking = BookingState(service="Men's Haircut")
    command = ActionCommand(command_type=ActionEnum.VALIDATE_SERVICE)
    result = ActionSummary(
        command_type=ActionEnum.VALIDATE_SERVICE,
        input={},
        success=True,
        result_summary={"service": "Men's Haircut"},
        duration_ms=1,
    )

    decision = policy.resolve(context, command, result)

    assert decision.set_booking_service == "Men's Haircut"
    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.next_stage == StageEnum.COLLECTING_DATE
    assert "date" in (decision.response_prompt or "").lower()


def test_resolve_validate_service_ambiguous_offers_selection():
    policy = DecisionPolicy()
    context = _fresh_context()
    context.state.booking = BookingState(service="haircut")
    command = ActionCommand(command_type=ActionEnum.VALIDATE_SERVICE)
    result = ActionSummary(
        command_type=ActionEnum.VALIDATE_SERVICE,
        input={},
        success=True,
        result_summary={
            "ambiguous_services": [
                {"id": "1", "name": "Men's Haircut", "price_text": "$30"},
                {"id": "2", "name": "Women's Haircut", "price_text": "$60"},
            ]
        },
        duration_ms=1,
    )

    decision = policy.resolve(context, command, result)

    assert decision.next_stage == StageEnum.OFFERING_SERVICES
    assert decision.offered_services is not None
    assert len(decision.offered_services) == 2
    assert "1)" in (decision.response_prompt or "")


def test_resolve_validate_service_with_datetime_queues_search_slots():
    policy = DecisionPolicy()
    context = _fresh_context()
    context.state.booking = BookingState(
        service="haircut",
        date="2026-08-05",
        time="14:00",
    )
    command = ActionCommand(command_type=ActionEnum.VALIDATE_SERVICE)
    result = ActionSummary(
        command_type=ActionEnum.VALIDATE_SERVICE,
        input={},
        success=True,
        result_summary={"service": "Men's Haircut"},
        duration_ms=1,
    )

    decision = policy.resolve(context, command, result)

    assert decision.set_booking_service == "Men's Haircut"
    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.SEARCH_SLOTS


def test_booking_flow_validate_then_offer_then_select_asks_date():
    """Ambiguous service is resolved before date/time questions."""
    policy = DecisionPolicy()
    context = _fresh_context()
    decide = policy.decide(
        context,
        _book_nlu(
            service=EntityValue(
                raw_text="haircut",
                resolved="haircut",
                confidence=1.0,
            ),
        ),
    )
    assert decide.action_command is not None
    assert decide.action_command.command_type == ActionEnum.VALIDATE_SERVICE

    offered = [
        {"id": "1", "name": "Men's Haircut", "price_text": "$30"},
        {"id": "2", "name": "Women's Haircut", "price_text": "$60"},
    ]
    after_validate = policy.resolve(
        context.model_copy(
            update={
                "state": context.state.model_copy(
                    update={"booking": BookingState(service="haircut")},
                ),
            },
        ),
        ActionCommand(command_type=ActionEnum.VALIDATE_SERVICE),
        ActionSummary(
            command_type=ActionEnum.VALIDATE_SERVICE,
            input={},
            success=True,
            result_summary={"ambiguous_services": offered},
            duration_ms=1,
        ),
    )
    assert after_validate.next_stage == StageEnum.OFFERING_SERVICES
    assert "1)" in (after_validate.response_prompt or "")

    selecting = SessionContext(
        session_id="test-session",
        tenant_id=None,
        turn_index=2,
        state=StateSnapshot(
            stage=StageEnum.OFFERING_SERVICES,
            booking=BookingState(service="haircut"),
            customer=CustomerState(),
            offered_slots=[],
            offered_services=offered,
        ),
    )
    after_select = policy.decide(
        selecting,
        _book_nlu(),
        user_text="the first one",
    )
    assert after_select.set_booking_service == "Men's Haircut"
    assert after_select.action_command is None
    assert after_select.next_stage == StageEnum.COLLECTING_DATE


def test_resolve_cancel_booking_resets_state_for_next_task():
    policy = DecisionPolicy()
    context = _cancel_ready_context(pending_name="John Smith")
    context.state.stage = StageEnum.CONFIRM_CANCEL
    context.state.booking = BookingState(
        service="Haircut",
        date="2026-08-05",
        time="14:00",
        staff="Jane",
    )
    context.state.offered_slots = ["2026-08-05_14:00_Jane"]
    context.state.selected_slot_id = "2026-08-05_14:00_Jane"
    context.state.customer.name = "John Smith"
    command = ActionCommand(command_type=ActionEnum.CANCEL_BOOKING)
    result = ActionSummary(
        command_type=ActionEnum.CANCEL_BOOKING,
        input={},
        success=True,
        result_summary={"booking_id": "bk-99"},
        duration_ms=1,
    )

    decision = policy.resolve(context, command, result)

    assert decision.next_state is not None
    assert decision.next_stage == StageEnum.CANCELLED
    assert decision.response_prompt is not None
    _assert_reset_for_new_task_state(
        decision.next_state,
        expected_stage=StageEnum.CANCELLED,
        expected_name="John Smith",
        expected_phone="555-0100",
    )


def test_end_conversation_resets_state_for_next_task():
    policy = DecisionPolicy()
    context = _confirming_phone_context()
    context.state.customer.name = "Alex"
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={},
    )

    decision = policy.decide(
        context,
        nlu,
        user_text="I want to talk to a human",
    )

    assert decision.decision_type == DecisionType.END
    assert decision.next_stage == StageEnum.COMPLETED
    assert decision.next_state is not None
    assert decision.response_prompt == messages.end_prompt()
    _assert_reset_for_new_task_state(
        decision.next_state,
        expected_stage=StageEnum.COMPLETED,
        expected_name="Alex",
        expected_phone="555-0100",
    )


def test_new_booking_after_completed_starts_clean():
    policy = DecisionPolicy()
    context = _confirming_phone_context()
    context.state.customer.name = "Alex"
    context.state.customer.phone_confirmed = True
    resolve_decision = policy.resolve(
        context,
        ActionCommand(command_type=ActionEnum.CREATE_BOOKING),
        ActionSummary(
            command_type=ActionEnum.CREATE_BOOKING,
            input={},
            success=True,
            result_summary={
                "booking_id": "bk-1",
                "service": "Haircut",
                "price_text": "$30",
                "date": "2026-08-05",
                "time": "14:00",
            },
            duration_ms=1,
        ),
    )
    assert resolve_decision.next_state is not None

    next_context = context.model_copy(update={"state": resolve_decision.next_state})
    follow_up = policy.decide(
        next_context,
        NluResult(
            intent=IntentEnum.BOOK_APPOINTMENT,
            confidence=1.0,
            entities={},
        ),
    )

    assert follow_up.action_command is None
    assert follow_up.next_stage == StageEnum.COLLECTING_SERVICE
    assert follow_up.response_prompt == messages.ask_prompt(ActionEnum.ASK_SERVICE)


def _confirm_booking_context() -> SessionContext:
    return SessionContext(
        session_id="test-session",
        tenant_id=None,
        turn_index=6,
        state=StateSnapshot(
            stage=StageEnum.CONFIRM_BOOKING,
            booking=BookingState(
                service="Haircut",
                date="2026-08-05",
                time="14:00",
                staff="Jane",
            ),
            customer=CustomerState(
                phone="555-0100",
                phone_confirmed=True,
                name="Alex",
            ),
            offered_slots=["2026-08-05_14:00_Jane"],
            selected_slot_id="2026-08-05_14:00_Jane",
        ),
    )


def test_resolve_confirm_booking_asks_for_yes_no():
    policy = DecisionPolicy()
    command = ActionCommand(command_type=ActionEnum.CONFIRM_BOOKING)
    result = ActionSummary(
        command_type=ActionEnum.CONFIRM_BOOKING,
        input={},
        success=True,
        result_summary={
            "service": "Haircut",
            "price_text": "$30",
            "date": "2026-08-05",
            "time": "14:00",
            "staff": "Jane",
        },
        duration_ms=1,
    )

    decision = policy.resolve(_confirm_booking_context(), command, result)

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.next_stage == StageEnum.CONFIRM_BOOKING
    assert decision.response_prompt == messages.confirm_booking_prompt(
        "Haircut",
        "$30",
        "2026-08-05",
        "14:00",
    )


def test_confirm_booking_yes_dispatches_create_booking():
    policy = DecisionPolicy()
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "confirmation": EntityValue(
                raw_text="yes",
                resolved="yes",
                confidence=1.0,
            ),
        },
    )
    decision = policy.decide(_confirm_booking_context(), nlu, user_text="yes")

    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.CREATE_BOOKING


def test_confirm_booking_no_returns_to_collecting_time():
    policy = DecisionPolicy()
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "confirmation": EntityValue(
                raw_text="no",
                resolved="no",
                confidence=1.0,
            ),
        },
    )
    decision = policy.decide(_confirm_booking_context(), nlu, user_text="no")

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.next_stage == StageEnum.COLLECTING_TIME
    assert decision.clear_offered_slots is True
    assert decision.clear_booking_field == "time"
    assert decision.response_prompt == messages.booking_confirmation_declined_prompt()


def test_confirm_booking_ambiguous_reprompts():
    policy = DecisionPolicy()
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={},
    )
    decision = policy.decide(_confirm_booking_context(), nlu, user_text="maybe")

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.next_stage == StageEnum.CONFIRM_BOOKING
    assert decision.response_prompt == messages.confirm_booking_clarify_prompt()


def test_confirm_booking_honors_explicit_human_request():
    policy = DecisionPolicy()
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={},
    )
    decision = policy.decide(
        _confirm_booking_context(),
        nlu,
        user_text="I want to talk to a human",
    )

    assert decision.decision_type == DecisionType.END
    assert decision.next_stage == StageEnum.COMPLETED
