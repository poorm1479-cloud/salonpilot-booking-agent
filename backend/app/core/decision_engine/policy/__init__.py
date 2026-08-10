"""Maps session state and NLU output to a ``DecisionSummary``."""

from app.core.decision_engine import messages
from app.core.decision_engine.conditions import (
    ambiguous_services_from_action_result,
    booking_from_offered_slot_id,
    has_date,
    has_service,
    has_time,
    is_awaiting_booking_confirmation,
    is_awaiting_cancel_confirmation,
    is_awaiting_cancel_name_confirmation,
    is_awaiting_cancel_phone_confirmation,
    is_awaiting_cancel_selection,
    is_awaiting_phone_confirmation,
    is_awaiting_service_selection,
    is_awaiting_slot_selection,
    offered_slots_from_action_result,
    parse_offered_slot_id,
)
from app.core.decision_engine.policy.booking_flow import BookingFlow
from app.core.decision_engine.policy.cancel_flow import CancelFlow
from app.core.decision_engine.policy.phone_confirmation import PhoneConfirmationFlow
from app.core.decision_engine.policy.service_selection import ServiceSelectionFlow
from app.core.decision_engine.policy.shared import STAGE_FOR_FIELD, PolicyShared
from app.core.decision_engine.policy.slot_selection import SlotSelectionFlow
from app.core.decision_engine.rules import ConversationRule
from app.core.session_manager.context import SessionContext
from app.schemas.action import ActionCommand, ActionErrorCode, ActionSummary, InvalidBookingField
from app.schemas.decision import DecisionSummary, DecisionType
from app.schemas.enums.action import ActionEnum
from app.schemas.enums.intent import IntentEnum
from app.schemas.enums.stage import StageEnum
from app.schemas.nlu import NluResult


class DecisionPolicy:
    def __init__(self) -> None:
        self._shared = PolicyShared()
        self._phone_flow = PhoneConfirmationFlow(self._shared)
        self._cancel_flow = CancelFlow(self._shared, self._phone_flow)
        self._booking_flow = BookingFlow(self._shared, self._phone_flow)
        self._slot_flow = SlotSelectionFlow(
            self._shared,
            self._cancel_flow,
            self._booking_flow,
        )
        self._service_flow = ServiceSelectionFlow(
            self._shared,
            self._cancel_flow,
            self._booking_flow,
        )
        self._phone_flow.set_cancel_flow(self._cancel_flow)

    def decide(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        *,
        user_text: str = "",
    ) -> DecisionSummary:
        intent = nlu_result.intent
        merged_state = self._shared.merged_state(context, nlu_result)

        if is_awaiting_cancel_name_confirmation(context.state):
            return self._cancel_flow.decide_while_confirm_cancel_name(
                context,
                nlu_result,
                user_text=user_text,
            )

        if is_awaiting_cancel_confirmation(context.state):
            return self._cancel_flow.decide_while_confirm_cancel(
                context,
                nlu_result,
                user_text=user_text,
            )

        if is_awaiting_booking_confirmation(context.state):
            return self._booking_flow.decide_while_confirm_booking(
                context,
                nlu_result,
                user_text=user_text,
            )

        if is_awaiting_cancel_selection(context.state):
            return self._cancel_flow.decide_while_confirm_cancel_select(
                context,
                nlu_result,
                merged_state,
                user_text=user_text,
            )

        if is_awaiting_cancel_phone_confirmation(context.state, merged_state):
            return self._cancel_flow.decide_cancel_phone_confirmation(
                context,
                nlu_result,
                merged_state,
            )

        if is_awaiting_phone_confirmation(context.state, merged_state):
            return self._phone_flow.decide_while_awaiting_phone_confirmation(
                context,
                nlu_result,
                merged_state,
                user_text=user_text,
            )

        if is_awaiting_service_selection(merged_state):
            return self._service_flow.decide_while_awaiting_service_selection(
                context,
                nlu_result,
                merged_state,
                user_text=user_text,
            )

        if is_awaiting_slot_selection(merged_state):
            return self._slot_flow.decide_while_awaiting_slot_selection(
                context,
                nlu_result,
                merged_state,
                user_text=user_text,
            )

        if intent == IntentEnum.CANCEL_APPOINTMENT:
            return self._cancel_flow.decide_cancel_flow(
                context,
                nlu_result,
                merged_state,
                user_text=user_text,
            )
        if intent == IntentEnum.CHANGE_APPOINTMENT:
            return self._shared.from_rule(
                ConversationRule.CHANGE_BOOKING,
                "User requested appointment change",
                merged_state,
            )
        if intent == IntentEnum.TRANSFER_HUMAN:
            return self._shared.from_rule(
                ConversationRule.END_CONVERSATION,
                "User requested human transfer",
                merged_state,
            )
        if intent == IntentEnum.GREETING:
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="User greeted the assistant",
                had_action=False,
                action_command=None,
                response_prompt=messages.greeting_prompt(),
                next_stage=self._shared.resolve_stage(merged_state, None),
            )
        if intent in (
            IntentEnum.ASK_SERVICE,
            IntentEnum.ASK_HOURS,
            IntentEnum.ASK_LOCATION,
        ):
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason=f"Informational intent: {intent}",
                had_action=False,
                action_command=None,
                response_prompt=messages.message_for_info_intent(intent),
                next_stage=self._shared.resolve_stage(merged_state, None),
            )
        if intent == IntentEnum.ASK_PRICE:
            if has_service(merged_state.booking):
                return DecisionSummary(
                    decision_type=DecisionType.EXECUTE_ACTION,
                    reason="Informational intent: ASK_PRICE with service",
                    had_action=True,
                    action_command=ActionCommand(
                        command_type=ActionEnum.LOOKUP_SERVICE_PRICE
                    ),
                    next_stage=self._shared.resolve_stage(merged_state, None),
                )
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="Informational intent: ASK_PRICE missing service",
                had_action=False,
                action_command=None,
                response_prompt=messages.ask_price_which_service_prompt(),
                next_stage=self._shared.resolve_stage(merged_state, None),
            )
        if intent == IntentEnum.UNKNOWN:
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="Could not determine user intent",
                had_action=False,
                action_command=None,
                response_prompt=messages.fallback_prompt(),
                next_stage=self._shared.resolve_stage(merged_state, None),
            )

        if intent == IntentEnum.BOOK_APPOINTMENT:
            return self._booking_flow.decide_booking_flow(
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
            next_stage=self._shared.resolve_stage(merged_state, None),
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
            return self._cancel_flow.resolve_find_cancelable(
                context,
                action_command,
                action_result,
            )

        ambiguous = ambiguous_services_from_action_result(action_result.result_summary)
        if ambiguous is not None and action_result.command_type in (
            ActionEnum.SEARCH_SLOTS,
            ActionEnum.RECOMMEND_SLOTS,
            ActionEnum.LOOKUP_SERVICE_PRICE,
            ActionEnum.VALIDATE_SERVICE,
        ):
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="Ambiguous service; offering catalog matches",
                had_action=True,
                action_command=action_command,
                response_prompt=messages.offer_services_prompt(ambiguous),
                next_stage=StageEnum.OFFERING_SERVICES,
                offered_services=ambiguous,
            )

        if action_result.command_type == ActionEnum.VALIDATE_SERVICE:
            result = action_result.result_summary or {}
            service_name = str(result.get("service") or "").strip()
            booking = context.state.booking.model_copy(
                update={
                    "service": service_name or context.state.booking.service,
                    "confirmed_service_name": service_name
                    or context.state.booking.service,
                },
            )
            if not has_date(booking):
                return DecisionSummary(
                    decision_type=DecisionType.ASK_MORE_INFO,
                    reason="Service validated; date missing",
                    had_action=True,
                    action_command=action_command,
                    response_prompt=messages.ask_prompt(ActionEnum.ASK_DATE),
                    next_stage=StageEnum.COLLECTING_DATE,
                    set_booking_service=service_name or None,
                    clear_offered_services=True,
                )
            if not has_time(booking):
                return DecisionSummary(
                    decision_type=DecisionType.ASK_MORE_INFO,
                    reason="Service validated; time missing",
                    had_action=True,
                    action_command=action_command,
                    response_prompt=messages.ask_prompt(ActionEnum.ASK_TIME),
                    next_stage=StageEnum.COLLECTING_TIME,
                    set_booking_service=service_name or None,
                    clear_offered_services=True,
                )
            return DecisionSummary(
                decision_type=DecisionType.EXECUTE_ACTION,
                reason="Service validated; searching slots",
                had_action=True,
                action_command=ActionCommand(command_type=ActionEnum.SEARCH_SLOTS),
                set_booking_service=service_name or None,
                clear_offered_services=True,
            )

        if action_result.command_type == ActionEnum.LOOKUP_SERVICE_PRICE:
            result = action_result.result_summary or {}
            service_name = str(result.get("service") or "That service")
            price_text = str(result.get("price_text") or "")
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="Post-action resolution",
                had_action=True,
                action_command=action_command,
                response_prompt=messages.message_for_service_price(
                    service_name,
                    price_text,
                ),
                next_stage=self._shared.resolve_stage(context.state, action_result),
                clear_offered_services=True,
            )

        if action_result.command_type == ActionEnum.CONFIRM_BOOKING:
            result = action_result.result_summary or {}
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="Post-action resolution",
                had_action=True,
                action_command=action_command,
                response_prompt=messages.confirm_booking_prompt(
                    str(result.get("service") or "your appointment"),
                    str(result.get("price_text") or ""),
                    str(result.get("date") or ""),
                    str(result.get("time") or ""),
                ),
                next_stage=StageEnum.CONFIRM_BOOKING,
            )

        if action_result.command_type == ActionEnum.CREATE_BOOKING:
            result = action_result.result_summary or {}
            text = messages.booking_created_prompt(
                str(result.get("service") or "your appointment"),
                str(result.get("price_text") or ""),
                str(result.get("date") or ""),
                str(result.get("time") or ""),
            )
            decision = DecisionSummary(
                decision_type=DecisionType.EXECUTE_ACTION,
                reason="Post-action resolution",
                had_action=True,
                action_command=action_command,
                response_prompt=text,
                next_stage=StageEnum.COMPLETED,
                clear_pending_cancel=False,
            )
            return self._shared.finalize_with_reset(decision, context.state)

        state = context.state.model_copy(deep=True)
        offered_slots: list[str] | None = None
        if action_result.command_type in (
            ActionEnum.SEARCH_SLOTS,
            ActionEnum.RECOMMEND_SLOTS,
        ):
            offered_slots = offered_slots_from_action_result(action_result.result_summary)
            if offered_slots is not None:
                state = state.model_copy(update={"offered_slots": offered_slots})

        if (
            action_result.command_type == ActionEnum.RECOMMEND_SLOTS
            and offered_slots
        ):
            text = messages.recommend_slots_prompt(offered_slots)
        elif (
            action_result.command_type == ActionEnum.SEARCH_SLOTS
            and offered_slots
        ):
            matched_slot_id = self._matching_offered_slot(
                offered_slots,
                context.state.booking.time,
            )
            if matched_slot_id is not None:
                selected_state = state.model_copy(
                    update={
                        "selected_slot_id": matched_slot_id,
                        "booking": booking_from_offered_slot_id(
                            matched_slot_id,
                            state.booking,
                        ),
                        "offered_slots": [],
                    },
                )
                decision = self._booking_flow.decide_after_slot_ready(
                    context.model_copy(update={"state": selected_state}),
                    NluResult(intent=IntentEnum.BOOK_APPOINTMENT, confidence=1.0, entities={}),
                    selected_state,
                    selected_slot_id=matched_slot_id,
                    had_action=True,
                    action_command=action_command,
                )
                return decision.model_copy(
                    update={
                        "offered_slots": [],
                        "clear_offered_services": True,
                    },
                )
            text = messages.offer_slots_prompt(offered_slots)
        else:
            text = messages.message_for_action(
                action_command.command_type,
                success=True,
            )
            if text is None:
                text = messages.fallback_prompt()

        decision = DecisionSummary(
            decision_type=DecisionType.EXECUTE_ACTION,
            reason="Post-action resolution",
            had_action=True,
            action_command=action_command,
            response_prompt=text,
            next_stage=self._shared.resolve_stage(state, action_result),
            offered_slots=offered_slots,
            clear_offered_services=True,
            clear_pending_cancel=(
                action_result.command_type == ActionEnum.CANCEL_BOOKING
            ),
        )
        if action_result.command_type == ActionEnum.CANCEL_BOOKING:
            return self._shared.finalize_with_reset(decision, state)
        return decision

    @staticmethod
    def _matching_offered_slot(
        offered_slots: list[str],
        requested_time: str | None,
    ) -> str | None:
        if not requested_time or not requested_time.strip():
            return None
        requested = requested_time.strip()
        if len(requested) >= 5 and requested[2] == ":":
            requested = requested[:5]
        for slot_id in offered_slots:
            _, time, _ = parse_offered_slot_id(slot_id)
            slot_time = time.strip()
            if len(slot_time) >= 5 and slot_time[2] == ":":
                slot_time = slot_time[:5]
            if slot_time == requested:
                return slot_id
        return None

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
        elif action_command.command_type == ActionEnum.CONFIRM_BOOKING:
            match error_code:
                case ActionErrorCode.VALIDATION_FAILED:
                    if action_result.invalid_field is not None:
                        next_stage = STAGE_FOR_FIELD[action_result.invalid_field]
                        if action_result.invalid_field != "phone":
                            clear_booking_field = action_result.invalid_field
                    else:
                        next_stage = StageEnum.COLLECTING_TIME
                case ActionErrorCode.SYSTEM_ERROR:
                    next_stage = StageEnum.TRANSFERRED
        elif action_command.command_type in (
            ActionEnum.SEARCH_SLOTS,
            ActionEnum.RECOMMEND_SLOTS,
        ):
            # Date (or remaining times that day) did not work — keep service,
            # re-ask date, and drop time so we do not reuse a stale slot time.
            next_stage = StageEnum.COLLECTING_DATE
            clear_booking_field = "date"
            clear_offered_slots = True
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
        elif action_command.command_type == ActionEnum.LOOKUP_SERVICE_PRICE:
            match error_code:
                case ActionErrorCode.SYSTEM_ERROR:
                    next_stage = StageEnum.TRANSFERRED
        elif action_command.command_type == ActionEnum.VALIDATE_SERVICE:
            match error_code:
                case ActionErrorCode.VALIDATION_FAILED:
                    next_stage = StageEnum.COLLECTING_SERVICE
                    clear_booking_field = "service"
                case ActionErrorCode.SYSTEM_ERROR:
                    next_stage = StageEnum.TRANSFERRED

        decision = DecisionSummary(
            decision_type=DecisionType.ASK_MORE_INFO,
            reason=f"{action_command.command_type} failed: {error_code}",
            had_action=True,
            action_command=None,
            response_prompt=response_prompt,
            next_stage=next_stage,
            clear_offered_slots=clear_offered_slots,
            clear_booking_field=clear_booking_field,
        )
        if next_stage == StageEnum.TRANSFERRED:
            return self._shared.finalize_with_reset(decision, context.state)
        return decision
