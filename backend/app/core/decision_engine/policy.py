"""Maps session state and NLU output to a ``DecisionSummary``."""

from app.core.decision_engine import messages
from app.core.decision_engine.conditions import (
    booking_from_offered_slot_id,
    clear_offered_cancel_bookings,
    clear_offered_slot_selection,
    has_confirmed_phone,
    has_date,
    has_explicit_cancel_request,
    has_explicit_human_request,
    has_service,
    has_time,
    is_awaiting_cancel_confirmation,
    is_awaiting_cancel_name_confirmation,
    is_awaiting_cancel_phone_confirmation,
    is_awaiting_cancel_selection,
    is_awaiting_phone_confirmation,
    is_awaiting_slot_selection,
    is_ready_to_create_booking,
    merge_customer,
    merged_booking,
    names_roughly_match,
    offered_slots_from_action_result,
    phone_confirmation_no,
    phone_confirmation_yes,
    resolve_offered_cancel_booking_selection,
    resolve_offered_slot_selection,
    spoken_name_from_input,
)
from app.core.decision_engine.rules import ConversationRule
from app.core.session_manager.context import SessionContext
from app.schemas.action import ActionCommand, ActionErrorCode, ActionSummary, InvalidBookingField
from app.schemas.decision import DecisionSummary, DecisionType
from app.schemas.enums.action import ActionEnum
from app.schemas.enums.intent import IntentEnum
from app.schemas.enums.stage import StageEnum
from app.schemas.nlu import NluResult
from app.schemas.state import StateSnapshot


STAGE_FOR_FIELD: dict[InvalidBookingField, StageEnum] = {
    "service": StageEnum.COLLECTING_SERVICE,
    "date": StageEnum.COLLECTING_DATE,
    "time": StageEnum.COLLECTING_TIME,
    "staff": StageEnum.CONFIRMING,
    "phone": StageEnum.CONFIRMING,
}


class DecisionPolicy:
    def decide(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        *,
        user_text: str = "",
    ) -> DecisionSummary:
        intent = nlu_result.intent
        merged_state = self._merged_state(context, nlu_result)

        if is_awaiting_cancel_name_confirmation(context.state):
            return self._decide_while_confirm_cancel_name(
                context,
                nlu_result,
                user_text=user_text,
            )

        if is_awaiting_cancel_confirmation(context.state):
            return self._decide_while_confirm_cancel(
                context,
                nlu_result,
                user_text=user_text,
            )

        if is_awaiting_cancel_selection(context.state):
            return self._decide_while_confirm_cancel_select(
                context,
                nlu_result,
                merged_state,
                user_text=user_text,
            )

        if is_awaiting_cancel_phone_confirmation(context.state, merged_state):
            return self._decide_cancel_phone_confirmation(
                context,
                nlu_result,
                merged_state,
            )

        if is_awaiting_phone_confirmation(context.state, merged_state):
            return self._decide_while_awaiting_phone_confirmation(
                context,
                nlu_result,
                merged_state,
                user_text=user_text,
            )

        if is_awaiting_slot_selection(merged_state):
            return self._decide_while_awaiting_slot_selection(
                context,
                nlu_result,
                merged_state,
                user_text=user_text,
            )

        if intent == IntentEnum.CANCEL_APPOINTMENT:
            return self._decide_cancel_flow(
                context,
                nlu_result,
                merged_state,
                user_text=user_text,
            )
        if intent == IntentEnum.CHANGE_APPOINTMENT:
            return self._from_rule(
                ConversationRule.CHANGE_BOOKING,
                "User requested appointment change",
                merged_state,
            )
        if intent == IntentEnum.TRANSFER_HUMAN:
            return self._from_rule(
                ConversationRule.END_CONVERSATION,
                "User requested human transfer",
            )
        if intent == IntentEnum.UNKNOWN:
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="Could not determine user intent",
                had_action=False,
                action_command=None,
                response_prompt=messages.fallback_prompt(),
                next_stage=self._resolve_stage(merged_state, None),
            )

        if intent == IntentEnum.BOOK_APPOINTMENT:
            return self._decide_booking_flow(
                context,
                nlu_result,
                merged_state,
                user_text=user_text,
            )

        return DecisionSummary(
            decision_type=DecisionType.ASK_MORE_INFO,
            reason="Intent not handled by booking policy",
            had_action=False,
            action_command=None,
            response_prompt=messages.fallback_prompt(),
            next_stage=self._resolve_stage(merged_state, None),
        )

    def resolve(
        self,
        context: SessionContext,
        action_command: ActionCommand,
        action_result: ActionSummary,
    ) -> DecisionSummary:
        """Called only when decide() returned EXECUTE_ACTION and the action ran."""
        if not action_result.success:
            return self._resolve_failure(context, action_command, action_result)

        if action_result.command_type == ActionEnum.FIND_CANCELABLE_BOOKING:
            return self._resolve_find_cancelable(
                context,
                action_command,
                action_result,
            )

        state = context.state.model_copy(deep=True)
        offered_slots: list[str] | None = None
        if action_result.command_type == ActionEnum.SEARCH_SLOTS:
            offered_slots = offered_slots_from_action_result(action_result.result_summary)
            if offered_slots is not None:
                state = state.model_copy(update={"offered_slots": offered_slots})

        text = messages.message_for_action(
            action_command.command_type,
            success=True,
        )
        if text is None:
            text = messages.fallback_prompt()

        return DecisionSummary(
            decision_type=DecisionType.EXECUTE_ACTION,
            reason="Post-action resolution",
            had_action=True,
            action_command=action_command,
            response_prompt=text,
            next_stage=self._resolve_stage(state, action_result),
            offered_slots=offered_slots,
            clear_pending_cancel=(
                action_result.command_type == ActionEnum.CANCEL_BOOKING
            ),
        )

    def _resolve_failure(
        self,
        context: SessionContext,
        action_command: ActionCommand,
        action_result: ActionSummary,
    ) -> DecisionSummary:
        error_code = action_result.error_code or ActionErrorCode.SYSTEM_ERROR
        response_prompt = messages.message_for_failure(
            action_command.command_type,
            error_code,
            invalid_field=action_result.invalid_field,
        )

        clear_offered_slots = False
        clear_booking_field: InvalidBookingField | None = None
        next_stage = context.state.stage

        if action_command.command_type == ActionEnum.CREATE_BOOKING:
            match error_code:
                case ActionErrorCode.SLOT_CONFLICT:
                    next_stage = StageEnum.SEARCHING_SLOT
                    clear_offered_slots = True
                case ActionErrorCode.VALIDATION_FAILED:
                    if action_result.invalid_field == "phone":
                        next_stage = StageEnum.CONFIRMING
                    elif action_result.invalid_field is not None:
                        next_stage = STAGE_FOR_FIELD[action_result.invalid_field]
                        if action_result.invalid_field != "phone":
                            clear_booking_field = action_result.invalid_field
                    else:
                        next_stage = StageEnum.COLLECTING_TIME
                case ActionErrorCode.SYSTEM_ERROR:
                    next_stage = StageEnum.TRANSFERRED
        elif action_command.command_type == ActionEnum.SEARCH_SLOTS:
            next_stage = StageEnum.COLLECTING_TIME
            clear_booking_field = "time"
        elif action_command.command_type == ActionEnum.FIND_CANCELABLE_BOOKING:
            match error_code:
                case ActionErrorCode.VALIDATION_FAILED:
                    if action_result.invalid_field == "phone":
                        next_stage = StageEnum.CONFIRMING_CANCEL
                    elif action_result.invalid_field is not None:
                        next_stage = STAGE_FOR_FIELD[action_result.invalid_field]
                        clear_booking_field = action_result.invalid_field
                case ActionErrorCode.SYSTEM_ERROR:
                    next_stage = StageEnum.TRANSFERRED
        elif action_command.command_type == ActionEnum.CANCEL_BOOKING:
            match error_code:
                case ActionErrorCode.SYSTEM_ERROR:
                    next_stage = StageEnum.TRANSFERRED

        return DecisionSummary(
            decision_type=DecisionType.ASK_MORE_INFO,
            reason=f"{action_command.command_type} failed: {error_code}",
            had_action=True,
            action_command=None,
            response_prompt=response_prompt,
            next_stage=next_stage,
            clear_offered_slots=clear_offered_slots,
            clear_booking_field=clear_booking_field,
        )

    def _decide_while_awaiting_phone_confirmation(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        merged_state: StateSnapshot,
        *,
        user_text: str = "",
    ) -> DecisionSummary:
        if has_explicit_human_request(user_text):
            return self._from_rule(
                ConversationRule.END_CONVERSATION,
                "User explicitly requested human transfer",
            )
        if has_explicit_cancel_request(user_text):
            return self._decide_cancel_flow(
                context,
                nlu_result,
                merged_state,
                user_text=user_text,
            )

        confirm_response = self._decide_phone_confirmation_response(
            context,
            nlu_result,
            merged_state,
        )
        assert confirm_response is not None
        return confirm_response

    def _decide_while_awaiting_slot_selection(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        merged_state: StateSnapshot,
        *,
        user_text: str = "",
    ) -> DecisionSummary:
        if has_explicit_human_request(user_text):
            return self._from_rule(
                ConversationRule.END_CONVERSATION,
                "User explicitly requested human transfer",
            )
        if has_explicit_cancel_request(user_text):
            return self._decide_cancel_flow(
                context,
                nlu_result,
                merged_state,
                user_text=user_text,
            )

        return self._decide_booking_flow(
            context,
            nlu_result,
            merged_state,
            user_text=user_text,
        )

    def _decide_cancel_flow(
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
        if slot_cleanup:
            merged_state = clear_offered_slot_selection(merged_state)
        if cancel_list_cleanup:
            merged_state = clear_offered_cancel_bookings(merged_state)

        def _finish(decision: DecisionSummary) -> DecisionSummary:
            updates: dict[str, bool] = {}
            if slot_cleanup:
                updates["clear_offered_slots"] = True
            if cancel_list_cleanup:
                updates["clear_offered_cancel_bookings"] = True
            if updates:
                return decision.model_copy(update=updates)
            return decision

        if has_explicit_human_request(user_text):
            return _finish(
                self._from_rule(
                    ConversationRule.END_CONVERSATION,
                    "User explicitly requested human transfer",
                ),
            )

        customer = merged_state.customer
        if customer.phone_format_invalid:
            return _finish(
                self._invalid_phone_format_decision(
                    "Phone entity failed format validation",
                    next_stage=StageEnum.CONFIRMING_CANCEL,
                ),
            )
        if customer.phone is None or customer.phone.strip() == "":
            return _finish(
                self._from_rule(
                    ConversationRule.ASK_PHONE,
                    "Phone number required to locate cancellation",
                    merged_state,
                    for_cancel_phone_flow=True,
                    for_cancel=True,
                ),
            )
        if not customer.phone_confirmed:
            return _finish(
                self._from_rule(
                    ConversationRule.CONFIRM_PHONE,
                    "Phone number needs confirmation for cancellation",
                    merged_state,
                    customer_phone=customer.phone,
                    for_cancel_phone_flow=True,
                ),
            )

        return _finish(
            self._from_rule(
                ConversationRule.FIND_CANCELABLE_BOOKING,
                "Phone confirmed; locating upcoming bookings to cancel",
                merged_state,
            ),
        )

    def _decide_booking_flow(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        merged_state: StateSnapshot,
        *,
        user_text: str = "",
    ) -> DecisionSummary:
        booking = merged_booking(merged_state, nlu_result)

        if not has_service(booking):
            return self._from_rule(
                ConversationRule.ASK_SERVICE,
                "Service information is required",
                merged_state,
            )
        if not has_date(booking):
            return self._from_rule(
                ConversationRule.ASK_DATE,
                "Service collected but date missing",
                merged_state,
            )
        if not has_time(booking):
            return self._from_rule(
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
            return self._from_rule(
                ConversationRule.SEARCH_SLOTS,
                "All booking fields collected for slot search",
                merged_state,
            )

        confirm_response = self._decide_phone_confirmation_response(
            context,
            nlu_result,
            merged_state,
        )
        if confirm_response is not None:
            return self._with_selected_slot(confirm_response, selected_slot_id)

        customer = merged_state.customer
        if not (customer.name and customer.name.strip()):
            return self._with_selected_slot(
                self._from_rule(
                    ConversationRule.ASK_NAME,
                    "Customer name required before booking",
                    merged_state,
                ),
                selected_slot_id,
            )
        if customer.phone_format_invalid:
            return self._with_selected_slot(
                self._invalid_phone_format_decision(
                    "Phone entity failed format validation",
                ),
                selected_slot_id,
            )
        if customer.phone is None or customer.phone.strip() == "":
            return self._with_selected_slot(
                self._from_rule(
                    ConversationRule.ASK_PHONE,
                    "Phone number required before booking",
                    merged_state,
                ),
                selected_slot_id,
            )
        if not customer.phone_confirmed:
            return self._with_selected_slot(
                self._from_rule(
                    ConversationRule.CONFIRM_PHONE,
                    "Phone number needs confirmation",
                    merged_state,
                    customer_phone=customer.phone,
                ),
                selected_slot_id,
            )

        return self._with_selected_slot(
            self._from_rule(
                ConversationRule.CREATE_BOOKING,
                "Customer phone confirmed; creating booking",
                merged_state,
            ),
            selected_slot_id,
        )

    def _decide_cancel_phone_confirmation(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        merged_state: StateSnapshot,
    ) -> DecisionSummary:
        if "phone" in nlu_result.entities:
            if merged_state.customer.phone_format_invalid:
                return self._invalid_phone_format_decision(
                    "Corrected phone number failed format validation",
                    next_stage=StageEnum.CONFIRMING_CANCEL,
                )
            return self._from_rule(
                ConversationRule.FIND_CANCELABLE_BOOKING,
                "User provided corrected phone number for cancellation",
                merged_state,
                set_phone_confirmed=True,
            )

        if phone_confirmation_yes(nlu_result):
            return self._from_rule(
                ConversationRule.FIND_CANCELABLE_BOOKING,
                "User confirmed phone number for cancellation",
                merged_state,
                set_phone_confirmed=True,
            )

        if phone_confirmation_no(nlu_result):
            return self._from_rule(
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

    def _decide_while_confirm_cancel(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        *,
        user_text: str = "",
    ) -> DecisionSummary:
        if has_explicit_human_request(user_text):
            return self._from_rule(
                ConversationRule.END_CONVERSATION,
                "User explicitly requested human transfer",
            )

        if phone_confirmation_yes(nlu_result):
            stored_name = context.state.pending_cancel_customer_name
            if stored_name is None or not stored_name.strip():
                return self._from_rule(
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

    def _decide_while_confirm_cancel_select(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        merged_state: StateSnapshot,
        *,
        user_text: str = "",
    ) -> DecisionSummary:
        if has_explicit_human_request(user_text):
            return self._from_rule(
                ConversationRule.END_CONVERSATION,
                "User explicitly requested human transfer",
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

    def _decide_while_confirm_cancel_name(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        *,
        user_text: str = "",
    ) -> DecisionSummary:
        if has_explicit_human_request(user_text):
            return self._from_rule(
                ConversationRule.END_CONVERSATION,
                "User explicitly requested human transfer",
            )

        stored_name = context.state.pending_cancel_customer_name or ""
        spoken = spoken_name_from_input(nlu_result, user_text)
        if names_roughly_match(spoken, stored_name):
            return self._from_rule(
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

        return DecisionSummary(
            decision_type=DecisionType.EXECUTE_ACTION,
            reason="Cancel name verification failed after retry",
            had_action=True,
            action_command=ActionCommand(command_type=ActionEnum.TRANSFER_AGENT),
            response_prompt=messages.cancel_name_verification_transfer_prompt(),
            next_stage=StageEnum.TRANSFERRED,
            clear_pending_cancel=True,
        )

    def _resolve_find_cancelable(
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

    @staticmethod
    def _with_selected_slot(
        decision: DecisionSummary,
        selected_slot_id: str | None,
    ) -> DecisionSummary:
        if selected_slot_id is None:
            return decision
        return decision.model_copy(update={"selected_slot_id": selected_slot_id})

    def _decide_phone_confirmation_response(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        merged_state: StateSnapshot,
    ) -> DecisionSummary | None:
        if not is_awaiting_phone_confirmation(context.state, merged_state):
            return None

        if "phone" in nlu_result.entities:
            if merged_state.customer.phone_format_invalid:
                return self._invalid_phone_format_decision(
                    "Corrected phone number failed format validation",
                )
            return self._from_rule(
                ConversationRule.CREATE_BOOKING,
                "User provided corrected phone number",
                merged_state,
                set_phone_confirmed=True,
            )

        if phone_confirmation_yes(nlu_result):
            return self._from_rule(
                ConversationRule.CREATE_BOOKING,
                "User confirmed phone number",
                merged_state,
                set_phone_confirmed=True,
            )

        if phone_confirmation_no(nlu_result):
            return self._from_rule(
                ConversationRule.ASK_PHONE,
                "User rejected phone number without replacement",
                merged_state,
                clear_customer_phone=True,
            )

        return DecisionSummary(
            decision_type=DecisionType.ASK_MORE_INFO,
            reason="Ambiguous phone confirmation response",
            had_action=False,
            action_command=None,
            response_prompt=messages.phone_confirmation_clarify_prompt(),
            next_stage=StageEnum.CONFIRMING,
        )

    @staticmethod
    def _invalid_phone_format_decision(
        reason: str,
        *,
        next_stage: StageEnum = StageEnum.CONFIRMING,
    ) -> DecisionSummary:
        return DecisionSummary(
            decision_type=DecisionType.ASK_MORE_INFO,
            reason=reason,
            had_action=False,
            action_command=None,
            response_prompt=messages.invalid_phone_format_prompt(),
            next_stage=next_stage,
        )

    def _from_rule(
        self,
        rule: ConversationRule,
        reason: str,
        merged_state: StateSnapshot | None = None,
        *,
        customer_phone: str | None = None,
        set_phone_confirmed: bool | None = None,
        clear_customer_phone: bool = False,
        for_cancel_phone_flow: bool = False,
        for_cancel: bool = False,
    ) -> DecisionSummary:
        phone_stage = (
            StageEnum.CONFIRMING_CANCEL
            if for_cancel_phone_flow
            else StageEnum.CONFIRMING
        )
        ask_prompt_map = {
            ConversationRule.ASK_SERVICE: ActionEnum.ASK_SERVICE,
            ConversationRule.ASK_DATE: ActionEnum.ASK_DATE,
            ConversationRule.ASK_TIME: ActionEnum.ASK_TIME,
            ConversationRule.ASK_STAFF: ActionEnum.ASK_STAFF,
            ConversationRule.ASK_NAME: ActionEnum.ASK_NAME,
            ConversationRule.ASK_PHONE: ActionEnum.ASK_PHONE,
        }
        execute_rules = {
            ConversationRule.SEARCH_SLOTS: ActionEnum.SEARCH_SLOTS,
            ConversationRule.CREATE_BOOKING: ActionEnum.CREATE_BOOKING,
            ConversationRule.FIND_CANCELABLE_BOOKING: ActionEnum.FIND_CANCELABLE_BOOKING,
            ConversationRule.CANCEL_BOOKING: ActionEnum.CANCEL_BOOKING,
        }

        if rule == ConversationRule.CONFIRM_PHONE:
            phone = customer_phone or ""
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason=reason,
                had_action=False,
                action_command=None,
                response_prompt=messages.confirm_phone_prompt(phone),
                next_stage=phone_stage,
            )

        if rule in ask_prompt_map:
            next_stage = (
                self._resolve_stage(merged_state, None)
                if merged_state is not None
                else None
            )
            if rule == ConversationRule.ASK_PHONE:
                next_stage = phone_stage
            if rule == ConversationRule.ASK_NAME:
                next_stage = StageEnum.CONFIRMING
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason=reason,
                had_action=False,
                action_command=None,
                response_prompt=messages.ask_prompt(
                    ask_prompt_map[rule],
                    for_cancel=for_cancel,
                ),
                next_stage=next_stage,
                clear_customer_phone=clear_customer_phone,
            )

        if rule in execute_rules:
            command = ActionCommand(command_type=execute_rules[rule])
            if rule == ConversationRule.CREATE_BOOKING and not (
                merged_state is not None
                and has_confirmed_phone(merged_state.customer)
            ):
                if set_phone_confirmed is not True:
                    raise RuntimeError(
                        "CREATE_BOOKING requires confirmed customer phone"
                    )
            return DecisionSummary(
                decision_type=DecisionType.EXECUTE_ACTION,
                reason=reason,
                had_action=True,
                action_command=command,
                set_phone_confirmed=set_phone_confirmed,
                clear_customer_phone=clear_customer_phone,
            )

        if rule == ConversationRule.CHANGE_BOOKING:
            return DecisionSummary(
                decision_type=DecisionType.EXECUTE_ACTION,
                reason=reason,
                had_action=True,
                action_command=None,
            )

        if rule == ConversationRule.END_CONVERSATION:
            return DecisionSummary(
                decision_type=DecisionType.END,
                reason=reason,
                had_action=False,
                action_command=None,
                response_prompt=messages.end_prompt(),
                next_stage=StageEnum.COMPLETED,
            )

        return DecisionSummary(
            decision_type=DecisionType.ASK_MORE_INFO,
            reason=reason,
            had_action=False,
            action_command=None,
            response_prompt=messages.fallback_prompt(),
            next_stage=(
                self._resolve_stage(merged_state, None)
                if merged_state is not None
                else None
            ),
        )

    @staticmethod
    def _merged_state(context: SessionContext, nlu_result: NluResult) -> StateSnapshot:
        state = context.state.model_copy(deep=True)
        state.booking = merged_booking(state, nlu_result)
        state.customer = merge_customer(state.customer, nlu_result)
        return state

    @staticmethod
    def _resolve_stage(
        state: StateSnapshot,
        action_result: ActionSummary | None,
    ) -> StageEnum:
        if action_result is not None and action_result.success:
            if action_result.command_type == ActionEnum.CREATE_BOOKING:
                return StageEnum.COMPLETED
            if action_result.command_type == ActionEnum.CANCEL_BOOKING:
                return StageEnum.CANCELLED

        booking = state.booking
        if not has_service(booking):
            return StageEnum.COLLECTING_SERVICE
        if not has_date(booking):
            return StageEnum.COLLECTING_DATE
        if not has_time(booking):
            return StageEnum.COLLECTING_TIME
        if state.offered_slots:
            return StageEnum.OFFERING_SLOTS
        if (
            action_result is not None
            and action_result.command_type == ActionEnum.SEARCH_SLOTS
        ):
            return StageEnum.SEARCHING_SLOT
        return StageEnum.CONFIRMING
