"""Unit tests for decision policy (no action executor)."""

from app.core.decision_engine.policy import DecisionPolicy
from app.core.session_manager.context import SessionContext
from app.schemas.action import ActionCommand, ActionErrorCode, ActionSummary, InvalidBookingField
from app.schemas.decision import DecisionType
from app.schemas.enums.action import ActionEnum
from app.schemas.enums.intent import IntentEnum
from app.schemas.enums.stage import StageEnum
from app.schemas.nlu import EntityValue, NluResult
from app.schemas.state import BookingState, CustomerState, StateSnapshot


def _empty_context() -> SessionContext:
    return SessionContext(
        session_id="test-session",
        tenant_id=None,
        turn_index=0,
        state=StateSnapshot(
            stage=StageEnum.COLLECTING_SERVICE,
            booking=BookingState(),
            customer=CustomerState(),
            offered_slots=[],
        ),
    )


def _book_intent_nlu() -> NluResult:
    return NluResult(intent=IntentEnum.BOOK_APPOINTMENT, confidence=1.0, entities={})


def test_decide_ask_service_when_booking_fields_missing():
    policy = DecisionPolicy()
    decision = policy.decide(_empty_context(), _book_intent_nlu())

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.had_action is False
    assert decision.response_prompt == "Which service would you like to book?"
    assert decision.next_stage == StageEnum.COLLECTING_SERVICE


def test_decide_ask_date_when_service_present():
    policy = DecisionPolicy()
    context = _empty_context()
    context.state.booking.service = "Haircut"
    context.state.booking.confirmed_service_name = "Haircut"
    decision = policy.decide(context, _book_intent_nlu())

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.response_prompt == "What date would you prefer?"
    assert decision.next_stage == StageEnum.COLLECTING_DATE


def test_decide_validate_service_when_service_unconfirmed():
    policy = DecisionPolicy()
    context = _empty_context()
    context.state.booking.service = "Haircut"
    decision = policy.decide(context, _book_intent_nlu())

    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.VALIDATE_SERVICE


def test_decide_ask_time_when_service_and_date_present():
    policy = DecisionPolicy()
    context = _empty_context()
    context.state.booking.service = "Haircut"
    context.state.booking.confirmed_service_name = "Haircut"
    context.state.booking.date = "2026-08-15"
    decision = policy.decide(context, _book_intent_nlu())

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.response_prompt == "What time would you prefer?"
    assert decision.next_stage == StageEnum.COLLECTING_TIME


def _slot_ready_context(
    *,
    phone: str | None = None,
    phone_confirmed: bool = False,
    name: str | None = "Alex",
) -> SessionContext:
    context = _empty_context()
    context.state.booking = BookingState(
        service="Haircut",
        confirmed_service_name="Haircut",
        date="2026-08-15",
        time="15:00",
    )
    context.state.selected_slot_id = "2026-08-15_15:00_Jane"
    context.state.customer.name = name
    context.state.customer.phone = phone
    context.state.customer.phone_confirmed = phone_confirmed
    return context


def test_decide_search_slots_when_time_collected_no_slot_selected():
    policy = DecisionPolicy()
    context = _empty_context()
    context.state.booking = BookingState(
        service="Haircut",
        confirmed_service_name="Haircut",
        date="2026-08-15",
        time="15:00",
    )
    decision = policy.decide(context, _book_intent_nlu())

    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.SEARCH_SLOTS


def test_decide_ask_name_when_slot_selected_and_name_missing():
    policy = DecisionPolicy()
    decision = policy.decide(_slot_ready_context(name=None), _book_intent_nlu())

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.response_prompt == "And could I get your name for the booking?"


def test_decide_ask_phone_when_name_present_and_phone_missing():
    policy = DecisionPolicy()
    decision = policy.decide(_slot_ready_context(), _book_intent_nlu())

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.response_prompt == (
        "What's the best phone number for your booking confirmation?"
    )


def test_decide_confirm_phone_when_phone_present_not_confirmed():
    policy = DecisionPolicy()
    decision = policy.decide(
        _slot_ready_context(phone="555-0100"),
        _book_intent_nlu(),
    )

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert "555-0100" in (decision.response_prompt or "")


def test_decide_create_booking_when_phone_confirmed():
    policy = DecisionPolicy()
    decision = policy.decide(
        _slot_ready_context(phone="555-0100", phone_confirmed=True),
        _book_intent_nlu(),
    )

    assert decision.decision_type == DecisionType.EXECUTE_ACTION
    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.CONFIRM_BOOKING


def test_decide_phone_confirmation_yes_creates_booking():
    policy = DecisionPolicy()
    context = _slot_ready_context(phone="555-0100")
    context.state.stage = StageEnum.CONFIRMING
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "confirmation": EntityValue(raw_text="yes", resolved="yes", confidence=1.0),
        },
    )
    decision = policy.decide(context, nlu)

    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.CONFIRM_BOOKING
    assert decision.set_phone_confirmed is True


def test_decide_phone_correction_on_confirm():
    policy = DecisionPolicy()
    context = _slot_ready_context(phone="555-0100")
    context.state.stage = StageEnum.CONFIRMING
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "phone": EntityValue(raw_text="555-9999", resolved="555-9999", confidence=1.0),
        },
    )
    decision = policy.decide(context, nlu)

    assert decision.action_command is not None
    assert decision.action_command.command_type == ActionEnum.CONFIRM_BOOKING
    assert decision.set_phone_confirmed is True


def _confirming_context() -> SessionContext:
    context = _empty_context()
    context.state.stage = StageEnum.CONFIRMING
    context.state.booking = BookingState(
        service="Haircut",
        date="2026-08-15",
        time="15:00",
        staff="Jane",
    )
    context.state.offered_slots = ["2026-08-15_15:00_Jane"]
    context.state.selected_slot_id = "2026-08-15_15:00_Jane"
    return context


def _failed_create(
    error_code: ActionErrorCode,
    *,
    invalid_field: InvalidBookingField | None = None,
) -> ActionSummary:
    return ActionSummary(
        command_type=ActionEnum.CREATE_BOOKING,
        input={},
        success=False,
        result_summary=None,
        duration_ms=1,
        error="debug",
        error_code=error_code,
        invalid_field=invalid_field,
    )


def test_resolve_create_booking_slot_conflict():
    policy = DecisionPolicy()
    command = ActionCommand(command_type=ActionEnum.CREATE_BOOKING)
    result = _failed_create(ActionErrorCode.SLOT_CONFLICT)
    decision = policy.resolve(_confirming_context(), command, result)

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert decision.action_command is None
    assert decision.next_stage == StageEnum.SEARCHING_SLOT
    assert decision.clear_offered_slots is True
    assert "another" in (decision.response_prompt or "").lower()


def test_resolve_create_booking_validation_failed_date():
    policy = DecisionPolicy()
    command = ActionCommand(command_type=ActionEnum.CREATE_BOOKING)
    result = _failed_create(
        ActionErrorCode.VALIDATION_FAILED,
        invalid_field="date",
    )
    decision = policy.resolve(_confirming_context(), command, result)

    assert decision.action_command is None
    assert decision.next_stage == StageEnum.COLLECTING_DATE
    assert decision.clear_booking_field == "date"
    assert decision.response_prompt is not None


def test_resolve_create_booking_system_error():
    policy = DecisionPolicy()
    command = ActionCommand(command_type=ActionEnum.CREATE_BOOKING)
    result = _failed_create(ActionErrorCode.SYSTEM_ERROR)
    decision = policy.resolve(_confirming_context(), command, result)

    assert decision.action_command is None
    assert decision.next_stage == StageEnum.TRANSFERRED
    assert decision.next_state is not None
    assert "connect" in (decision.response_prompt or "").lower()


def _cancel_intent_nlu() -> NluResult:
    return NluResult(intent=IntentEnum.CANCEL_APPOINTMENT, confidence=1.0, entities={})


def test_cancel_flow_asks_phone_without_service_or_date():
    policy = DecisionPolicy()
    decision = policy.decide(_empty_context(), _cancel_intent_nlu())

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert "phone" in (decision.response_prompt or "").lower()
    assert "service" not in (decision.response_prompt or "").lower()
    assert "date" not in (decision.response_prompt or "").lower()
    assert "book" not in (decision.response_prompt or "").lower()


def test_cancel_flow_empty_state_first_prompt_does_not_say_book():
    """Regression: cancel lookup must not reuse booking-phrased ask prompts."""
    policy = DecisionPolicy()
    decision = policy.decide(_empty_context(), _cancel_intent_nlu())

    assert decision.decision_type == DecisionType.ASK_MORE_INFO
    assert "book" not in (decision.response_prompt or "").lower()
    assert decision.next_stage == StageEnum.CONFIRMING_CANCEL
