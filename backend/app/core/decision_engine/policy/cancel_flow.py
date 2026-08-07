"""Cancellation flow for appointment cancellation."""

from app.core.decision_engine import messages
from app.core.decision_engine.conditions import (
    clear_offered_cancel_bookings,
    clear_offered_services,
    clear_offered_slot_selection,
    has_explicit_human_request,
    names_roughly_match,
    phone_confirmation_no,
    phone_confirmation_yes,
    resolve_offered_cancel_booking_selection,
    spoken_name_from_input,
)
from app.core.decision_engine.policy.phone_confirmation import PhoneConfirmationFlow
from app.core.decision_engine.policy.shared import PolicyShared
from app.core.decision_engine.rules import ConversationRule
from app.core.session_manager.context import SessionContext
from app.schemas.action import ActionCommand, ActionSummary
from app.schemas.decision import DecisionSummary, DecisionType
from app.schemas.enums.action import ActionEnum
from app.schemas.enums.stage import StageEnum
from app.schemas.nlu import NluResult
from app.schemas.state import StateSnapshot


class CancelFlow:
    def __init__(
        self,
        shared: PolicyShared,
        phone_flow: PhoneConfirmationFlow,
    ) -> None:
        self._shared = shared
        self._phone_flow = phone_flow

    def decide_cancel_flow(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        merged_state: StateSnapshot,
        *,
        user_text: str = "",
    ) -> DecisionSummary:
        slot_cleanup = bool(
            merged_state.selected_slot_id or merged_state.offered_slots
        )
        cancel_list_cleanup = bool(merged_state.offered_cancel_bookings)
        service_cleanup = bool(merged_state.offered_services)
        if slot_cleanup:
            merged_state = clear_offered_slot_selection(merged_state)
        if cancel_list_cleanup:
            merged_state = clear_offered_cancel_bookings(merged_state)
        if service_cleanup:
            merged_state = clear_offered_services(merged_state)

        def _finish(decision: DecisionSummary) -> DecisionSummary:
            updates: dict[str, bool] = {}
            if slot_cleanup:
                updates["clear_offered_slots"] = True
            if cancel_list_cleanup:
                updates["clear_offered_cancel_bookings"] = True
            if service_cleanup:
                updates["clear_offered_services"] = True
            if updates:
                return decision.model_copy(update=updates)
            return decision

        if has_explicit_human_request(user_text):
            return _finish(
                self._shared.from_rule(
                    ConversationRule.END_CONVERSATION,
                    "User explicitly requested human transfer",
                    merged_state,
                ),
            )

        customer = merged_state.customer
        if customer.phone_format_invalid:
            return _finish(
                self._phone_flow.invalid_phone_format_decision(
                    "Phone entity failed format validation",
                    next_stage=StageEnum.CONFIRMING_CANCEL,
                ),
            )
        if customer.phone is None or customer.phone.strip() == "":
            return _finish(
                self._shared.from_rule(
                    ConversationRule.ASK_PHONE,
                    "Phone number required to locate cancellation",
                    merged_state,
                    for_cancel_phone_flow=True,
                    for_cancel=True,
                ),
            )
        if not customer.phone_confirmed:
            return _finish(
                self._shared.from_rule(
                    ConversationRule.CONFIRM_PHONE,
                    "Phone number needs confirmation for cancellation",
                    merged_state,
                    customer_phone=customer.phone,
                    for_cancel_phone_flow=True,
                ),
            )

        return _finish(
            self._shared.from_rule(
                ConversationRule.FIND_CANCELABLE_BOOKING,
                "Phone confirmed; locating upcoming bookings to cancel",
                merged_state,
            ),
        )

    def decide_cancel_phone_confirmation(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        merged_state: StateSnapshot,
    ) -> DecisionSummary:
        if "phone" in nlu_result.entities:
            if merged_state.customer.phone_format_invalid:
                return self._phone_flow.invalid_phone_format_decision(
                    "Corrected phone number failed format validation",
                    next_stage=StageEnum.CONFIRMING_CANCEL,
                )
            return self._shared.from_rule(
                ConversationRule.FIND_CANCELABLE_BOOKING,
                "User provided corrected phone number for cancellation",
                merged_state,
                set_phone_confirmed=True,
            )

        if phone_confirmation_yes(nlu_result):
            return self._shared.from_rule(
                ConversationRule.FIND_CANCELABLE_BOOKING,
                "User confirmed phone number for cancellation",
                merged_state,
                set_phone_confirmed=True,
            )

        if phone_confirmation_no(nlu_result):
            return self._shared.from_rule(
                ConversationRule.ASK_PHONE,
                "User rejected phone number without replacement",
                merged_state,
                clear_customer_phone=True,
                for_cancel_phone_flow=True,
                for_cancel=True,
            )

        return DecisionSummary(
            decision_type=DecisionType.ASK_MORE_INFO,
            reason="Ambiguous phone confirmation response",
            had_action=False,
            action_command=None,
            response_prompt=messages.phone_confirmation_clarify_prompt(),
            next_stage=StageEnum.CONFIRMING_CANCEL,
        )

    def decide_while_confirm_cancel(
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
            stored_name = context.state.pending_cancel_customer_name
            if stored_name is None or not stored_name.strip():
                return self._shared.from_rule(
                    ConversationRule.CANCEL_BOOKING,
                    "User confirmed cancel; no stored name to verify",
                )
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="User confirmed cancel; verifying name",
                had_action=False,
                action_command=None,
                response_prompt=messages.confirm_cancel_name_prompt(),
                next_stage=StageEnum.CONFIRM_CANCEL_NAME,
                clear_cancel_name_retry=True,
            )

        if phone_confirmation_no(nlu_result):
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="User declined cancel confirmation",
                had_action=False,
                action_command=None,
                response_prompt=messages.cancel_aborted_prompt(),
                next_stage=StageEnum.COMPLETED,
                clear_pending_cancel=True,
                clear_offered_cancel_bookings=True,
            )

        return DecisionSummary(
            decision_type=DecisionType.ASK_MORE_INFO,
            reason="Ambiguous cancel confirmation response",
            had_action=False,
            action_command=None,
            response_prompt=messages.cancel_confirmation_clarify_prompt(),
            next_stage=StageEnum.CONFIRM_CANCEL,
        )

    def decide_while_confirm_cancel_select(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        merged_state: StateSnapshot,
        *,
        user_text: str = "",
    ) -> DecisionSummary:
        if has_explicit_human_request(user_text):
            return self._shared.from_rule(
                ConversationRule.END_CONVERSATION,
                "User explicitly requested human transfer",
                merged_state,
            )

        offered = merged_state.offered_cancel_bookings
        selected = resolve_offered_cancel_booking_selection(
            offered,
            nlu_result,
            user_text=user_text,
        )
        if selected is None:
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="Could not match user input to an offered cancel booking",
                had_action=False,
                action_command=None,
                response_prompt=messages.reselect_cancel_booking_prompt(offered),
                next_stage=StageEnum.CONFIRM_CANCEL_SELECT,
            )

        return DecisionSummary(
            decision_type=DecisionType.ASK_MORE_INFO,
            reason="Cancel booking selected; awaiting cancel confirmation",
            had_action=False,
            action_command=None,
            response_prompt=messages.confirm_cancel_prompt(
                str(selected.get("service", "")),
                str(selected.get("date", "")),
                str(selected.get("time", "")),
            ),
            next_stage=StageEnum.CONFIRM_CANCEL,
            pending_cancel_booking_id=str(selected.get("booking_id", "")),
            selected_cancel_booking=selected,
            clear_offered_cancel_bookings=True,
            clear_cancel_name_retry=True,
        )

    def decide_while_confirm_cancel_name(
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

        stored_name = context.state.pending_cancel_customer_name or ""
        spoken = spoken_name_from_input(nlu_result, user_text)
        if names_roughly_match(spoken, stored_name):
            return self._shared.from_rule(
                ConversationRule.CANCEL_BOOKING,
                "Cancel name verified",
            )

        if not context.state.cancel_name_retry_used:
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="Cancel name verification failed; one retry",
                had_action=False,
                action_command=None,
                response_prompt=messages.retry_confirm_cancel_name_prompt(),
                next_stage=StageEnum.CONFIRM_CANCEL_NAME,
                cancel_name_retry_used=True,
            )

        return self._shared.finalize_with_reset(
            DecisionSummary(
                decision_type=DecisionType.EXECUTE_ACTION,
                reason="Cancel name verification failed after retry",
                had_action=True,
                action_command=ActionCommand(command_type=ActionEnum.TRANSFER_AGENT),
                response_prompt=messages.cancel_name_verification_transfer_prompt(),
                next_stage=StageEnum.TRANSFERRED,
                clear_pending_cancel=True,
            ),
            context.state,
        )

    def resolve_find_cancelable(
        self,
        context: SessionContext,
        action_command: ActionCommand,
        action_result: ActionSummary,
    ) -> DecisionSummary:
        summary = action_result.result_summary
        if not isinstance(summary, dict):
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="Find cancelable booking returned unexpected result",
                had_action=True,
                action_command=action_command,
                response_prompt=messages.fallback_prompt(),
                next_stage=context.state.stage,
            )

        raw_bookings = summary.get("bookings")
        bookings: list[dict[str, str]] = []
        if isinstance(raw_bookings, list):
            for item in raw_bookings:
                if isinstance(item, dict) and item.get("booking_id"):
                    bookings.append(
                        {
                            "booking_id": str(item.get("booking_id", "")),
                            "service": str(item.get("service", "")),
                            "date": str(item.get("date", "")),
                            "time": str(item.get("time", "")),
                        }
                    )

        customer = summary.get("customer")
        stored_name = ""
        if isinstance(customer, dict):
            raw_name = customer.get("name")
            if raw_name is not None and str(raw_name).strip():
                stored_name = str(raw_name).strip()

        if not bookings:
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="No upcoming bookings found for phone number",
                had_action=True,
                action_command=action_command,
                response_prompt=messages.no_upcoming_bookings_prompt(),
                next_stage=StageEnum.CONFIRMING_CANCEL,
                clear_customer_phone=True,
                clear_offered_cancel_bookings=True,
                clear_pending_cancel=True,
            )

        if len(bookings) == 1:
            booking = bookings[0]
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="Booking found; awaiting cancel confirmation",
                had_action=True,
                action_command=action_command,
                response_prompt=messages.confirm_cancel_prompt(
                    booking["service"],
                    booking["date"],
                    booking["time"],
                ),
                next_stage=StageEnum.CONFIRM_CANCEL,
                pending_cancel_booking_id=booking["booking_id"],
                pending_cancel_customer_name=stored_name,
                selected_cancel_booking=booking,
                clear_offered_cancel_bookings=True,
                clear_cancel_name_retry=True,
            )

        return DecisionSummary(
            decision_type=DecisionType.ASK_MORE_INFO,
            reason="Multiple upcoming bookings found; awaiting selection",
            had_action=True,
            action_command=action_command,
            response_prompt=messages.select_cancel_booking_prompt(bookings),
            next_stage=StageEnum.CONFIRM_CANCEL_SELECT,
            offered_cancel_bookings=bookings,
            pending_cancel_customer_name=stored_name,
            clear_cancel_name_retry=True,
        )
