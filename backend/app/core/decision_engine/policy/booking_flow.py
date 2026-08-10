"""Booking creation flow."""

from app.core.decision_engine import messages
from app.core.decision_engine.conditions import (
    booking_from_offered_slot_id,
    has_date,
    has_date_recommendation_request,
    has_service,
    has_time,
    is_ready_to_create_booking,
    merged_booking,
    needs_service_validation,
    resolve_offered_slot_selection,
)
from app.core.decision_engine.policy.phone_confirmation import PhoneConfirmationFlow
from app.core.decision_engine.policy.shared import PolicyShared
from app.core.decision_engine.rules import ConversationRule
from app.core.session_manager.context import SessionContext
from app.schemas.action import ActionCommand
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
        if needs_service_validation(booking):
            return self._shared.from_rule(
                ConversationRule.VALIDATE_SERVICE,
                "Service needs catalog validation before continuing",
                merged_state,
            )
        if has_date_recommendation_request(
            user_text,
            conversation_history=merged_state.conversation_history,
            nlu_result=nlu_result,
        ):
            return self._shared.from_rule(
                ConversationRule.RECOMMEND_SLOTS,
                "User asked for a recommended available date/time",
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

        return self.decide_after_slot_ready(
            context,
            nlu_result,
            merged_state,
            selected_slot_id=selected_slot_id,
        )

    def decide_after_slot_ready(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        merged_state: StateSnapshot,
        *,
        selected_slot_id: str | None = None,
        had_action: bool = False,
        action_command: ActionCommand | None = None,
    ) -> DecisionSummary:
        """Name / phone-confirm / CONFIRM_BOOKING gates after a slot is selected."""
        confirm_response = self._phone_flow.decide_phone_confirmation_response(
            context,
            nlu_result,
            merged_state,
        )
        if confirm_response is not None:
            return self._annotate_slot_ready(
                self._shared.with_selected_slot(confirm_response, selected_slot_id),
                had_action=had_action,
                action_command=action_command,
            )

        customer = merged_state.customer
        if not (customer.name and customer.name.strip()):
            return self._annotate_slot_ready(
                self._shared.with_selected_slot(
                    self._shared.from_rule(
                        ConversationRule.ASK_NAME,
                        "Customer name required before booking",
                        merged_state,
                    ),
                    selected_slot_id,
                ),
                had_action=had_action,
                action_command=action_command,
            )
        if customer.phone_format_invalid:
            return self._annotate_slot_ready(
                self._shared.with_selected_slot(
                    self._phone_flow.invalid_phone_format_decision(
                        "Phone entity failed format validation",
                    ),
                    selected_slot_id,
                ),
                had_action=had_action,
                action_command=action_command,
            )
        if customer.phone is None or customer.phone.strip() == "":
            return self._annotate_slot_ready(
                self._shared.with_selected_slot(
                    self._shared.from_rule(
                        ConversationRule.ASK_PHONE,
                        "Phone number required before booking",
                        merged_state,
                    ),
                    selected_slot_id,
                ),
                had_action=had_action,
                action_command=action_command,
            )
        if not customer.phone_confirmed:
            return self._annotate_slot_ready(
                self._shared.with_selected_slot(
                    self._shared.from_rule(
                        ConversationRule.CONFIRM_PHONE,
                        "Phone number needs confirmation",
                        merged_state,
                        customer_phone=customer.phone,
                    ),
                    selected_slot_id,
                ),
                had_action=had_action,
                action_command=action_command,
            )

        return self._annotate_slot_ready(
            self._shared.with_selected_slot(
                self._shared.from_rule(
                    ConversationRule.CONFIRM_BOOKING,
                    "Customer phone confirmed; confirming booking details",
                    merged_state,
                ),
                selected_slot_id,
            ),
            had_action=had_action,
            action_command=action_command,
        )

    @staticmethod
    def _annotate_slot_ready(
        decision: DecisionSummary,
        *,
        had_action: bool,
        action_command: ActionCommand | None,
    ) -> DecisionSummary:
        if not had_action:
            return decision
        updates: dict = {"had_action": True}
        # Preserve a follow-up action (e.g. CONFIRM_BOOKING) from from_rule;
        # only stamp the completed SEARCH_SLOTS command when we are asking.
        if decision.action_command is None and action_command is not None:
            updates["action_command"] = action_command
        return decision.model_copy(update=updates)

    def decide_while_confirm_booking(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        *,
        user_text: str = "",
    ) -> DecisionSummary:
        return self._shared.decide_yes_no_gate(
            nlu_result,
            user_text,
            context.state,
            on_yes=lambda: self._shared.from_rule(
                ConversationRule.CREATE_BOOKING,
                "User confirmed booking details; creating booking",
                context.state,
            ),
            on_no=lambda: DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="User declined booking confirmation",
                had_action=False,
                action_command=None,
                response_prompt=messages.booking_confirmation_declined_prompt(),
                next_stage=StageEnum.COLLECTING_TIME,
                clear_offered_slots=True,
                clear_booking_field="time",
            ),
            ambiguous_prompt=messages.confirm_booking_clarify_prompt(),
            stay_stage=StageEnum.CONFIRM_BOOKING,
            ambiguous_reason="Ambiguous booking confirmation response",
        )
