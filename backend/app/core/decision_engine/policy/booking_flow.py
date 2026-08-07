"""Booking creation flow."""

from app.core.decision_engine import messages
from app.core.decision_engine.conditions import (
    booking_from_offered_slot_id,
    has_date,
    has_explicit_human_request,
    has_service,
    has_time,
    is_ready_to_create_booking,
    merged_booking,
    phone_confirmation_no,
    phone_confirmation_yes,
    resolve_offered_slot_selection,
)
from app.core.decision_engine.policy.phone_confirmation import PhoneConfirmationFlow
from app.core.decision_engine.policy.shared import PolicyShared
from app.core.decision_engine.rules import ConversationRule
from app.core.session_manager.context import SessionContext
from app.schemas.decision import DecisionSummary, DecisionType
from app.schemas.enums.stage import StageEnum
from app.schemas.nlu import NluResult
from app.schemas.state import StateSnapshot


class BookingFlow:
    def __init__(
        self,
        shared: PolicyShared,
        phone_flow: PhoneConfirmationFlow,
    ) -> None:
        self._shared = shared
        self._phone_flow = phone_flow

    def decide_booking_flow(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        merged_state: StateSnapshot,
        *,
        user_text: str = "",
    ) -> DecisionSummary:
        booking = merged_booking(merged_state, nlu_result)

        if not has_service(booking):
            return self._shared.from_rule(
                ConversationRule.ASK_SERVICE,
                "Service information is required",
                merged_state,
            )
        if not has_date(booking):
            return self._shared.from_rule(
                ConversationRule.ASK_DATE,
                "Service collected but date missing",
                merged_state,
            )
        if not has_time(booking):
            return self._shared.from_rule(
                ConversationRule.ASK_TIME,
                "Date collected but time missing",
                merged_state,
            )

        selected_slot_id: str | None = None
        if merged_state.offered_slots and not is_ready_to_create_booking(merged_state):
            slot_id = resolve_offered_slot_selection(
                merged_state.offered_slots,
                nlu_result,
                user_text=user_text,
            )
            if slot_id is None:
                return DecisionSummary(
                    decision_type=DecisionType.ASK_MORE_INFO,
                    reason="Could not match user input to an offered slot",
                    had_action=False,
                    action_command=None,
                    response_prompt=messages.reselect_slot_prompt(
                        merged_state.offered_slots,
                    ),
                    next_stage=StageEnum.OFFERING_SLOTS,
                )
            selected_slot_id = slot_id
            merged_state = merged_state.model_copy(
                update={
                    "selected_slot_id": slot_id,
                    "booking": booking_from_offered_slot_id(slot_id, booking),
                },
            )

        if not is_ready_to_create_booking(merged_state):
            return self._shared.from_rule(
                ConversationRule.SEARCH_SLOTS,
                "All booking fields collected for slot search",
                merged_state,
            )

        confirm_response = self._phone_flow.decide_phone_confirmation_response(
            context,
            nlu_result,
            merged_state,
        )
        if confirm_response is not None:
            return self._shared.with_selected_slot(confirm_response, selected_slot_id)

        customer = merged_state.customer
        if not (customer.name and customer.name.strip()):
            return self._shared.with_selected_slot(
                self._shared.from_rule(
                    ConversationRule.ASK_NAME,
                    "Customer name required before booking",
                    merged_state,
                ),
                selected_slot_id,
            )
        if customer.phone_format_invalid:
            return self._shared.with_selected_slot(
                self._phone_flow.invalid_phone_format_decision(
                    "Phone entity failed format validation",
                ),
                selected_slot_id,
            )
        if customer.phone is None or customer.phone.strip() == "":
            return self._shared.with_selected_slot(
                self._shared.from_rule(
                    ConversationRule.ASK_PHONE,
                    "Phone number required before booking",
                    merged_state,
                ),
                selected_slot_id,
            )
        if not customer.phone_confirmed:
            return self._shared.with_selected_slot(
                self._shared.from_rule(
                    ConversationRule.CONFIRM_PHONE,
                    "Phone number needs confirmation",
                    merged_state,
                    customer_phone=customer.phone,
                ),
                selected_slot_id,
            )

        return self._shared.with_selected_slot(
            self._shared.from_rule(
                ConversationRule.CONFIRM_BOOKING,
                "Customer phone confirmed; confirming booking details",
                merged_state,
            ),
            selected_slot_id,
        )

    def decide_while_confirm_booking(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        *,
        user_text: str = "",
    ) -> DecisionSummary:
        if has_explicit_human_request(user_text):
            return self._shared.from_rule(
                ConversationRule.END_CONVERSATION,
                "User explicitly requested human transfer",
                context.state,
            )

        if phone_confirmation_yes(nlu_result):
            return self._shared.from_rule(
                ConversationRule.CREATE_BOOKING,
                "User confirmed booking details; creating booking",
                context.state,
            )

        if phone_confirmation_no(nlu_result):
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="User declined booking confirmation",
                had_action=False,
                action_command=None,
                response_prompt=messages.booking_confirmation_declined_prompt(),
                next_stage=StageEnum.COLLECTING_TIME,
                clear_offered_slots=True,
                clear_booking_field="time",
            )

        return DecisionSummary(
            decision_type=DecisionType.ASK_MORE_INFO,
            reason="Ambiguous booking confirmation response",
            had_action=False,
            action_command=None,
            response_prompt=messages.confirm_booking_clarify_prompt(),
            next_stage=StageEnum.CONFIRM_BOOKING,
        )
