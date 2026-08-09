"""Shared helpers used across decision policy flows."""

from collections.abc import Callable

from app.core.decision_engine import messages
from app.core.decision_engine.conditions import (
    confirmation_no,
    confirmation_yes,
    has_confirmed_phone,
    has_date,
    has_explicit_human_request,
    has_service,
    has_time,
    merge_customer,
    merged_booking,
    reset_for_new_task,
)
from app.core.decision_engine.rules import ConversationRule
from app.core.session_manager.context import SessionContext
from app.schemas.action import ActionCommand, ActionSummary, InvalidBookingField
from app.schemas.decision import DecisionSummary, DecisionType
from app.schemas.enums.action import ActionEnum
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


class PolicyShared:
    def decide_yes_no_gate(
        self,
        nlu_result: NluResult,
        user_text: str,
        merged_state: StateSnapshot,
        *,
        on_yes: Callable[[], DecisionSummary],
        on_no: Callable[[], DecisionSummary],
        ambiguous_prompt: str,
        stay_stage: StageEnum,
        ambiguous_reason: str,
    ) -> DecisionSummary:
        """Shared yes/no confirmation gate (CONFIRM_CANCEL, CONFIRM_BOOKING)."""
        if has_explicit_human_request(user_text):
            return self.from_rule(
                ConversationRule.END_CONVERSATION,
                "User explicitly requested human transfer",
                merged_state,
            )

        if confirmation_yes(nlu_result):
            return on_yes()

        if confirmation_no(nlu_result):
            return on_no()

        return DecisionSummary(
            decision_type=DecisionType.ASK_MORE_INFO,
            reason=ambiguous_reason,
            had_action=False,
            action_command=None,
            response_prompt=ambiguous_prompt,
            next_stage=stay_stage,
        )

    def from_rule(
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
            ConversationRule.RECOMMEND_SLOTS: ActionEnum.RECOMMEND_SLOTS,
            ConversationRule.VALIDATE_SERVICE: ActionEnum.VALIDATE_SERVICE,
            ConversationRule.CONFIRM_BOOKING: ActionEnum.CONFIRM_BOOKING,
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
                self.resolve_stage(merged_state, None)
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
            if rule == ConversationRule.CONFIRM_BOOKING and not (
                merged_state is not None
                and has_confirmed_phone(merged_state.customer)
            ):
                if set_phone_confirmed is not True:
                    raise RuntimeError(
                        "CONFIRM_BOOKING requires confirmed customer phone"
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
                decision_type=DecisionType.ASK_MORE_INFO,
                reason=reason,
                had_action=False,
                action_command=None,
                response_prompt=messages.change_not_supported_prompt(),
            )

        if rule == ConversationRule.END_CONVERSATION:
            decision = DecisionSummary(
                decision_type=DecisionType.END,
                reason=reason,
                had_action=False,
                action_command=None,
                response_prompt=messages.end_prompt(),
                next_stage=StageEnum.COMPLETED,
            )
            if merged_state is not None:
                return self.finalize_with_reset(decision, merged_state)
            return decision

        return DecisionSummary(
            decision_type=DecisionType.ASK_MORE_INFO,
            reason=reason,
            had_action=False,
            action_command=None,
            response_prompt=messages.fallback_prompt(),
            next_stage=(
                self.resolve_stage(merged_state, None)
                if merged_state is not None
                else None
            ),
        )

    @staticmethod
    def finalize_with_reset(
        decision: DecisionSummary,
        state: StateSnapshot,
        *,
        keep_customer_info: bool = True,
    ) -> DecisionSummary:
        """Clear flow-specific state while preserving terminal stages.

        Terminal stages (COMPLETED / CANCELLED / TRANSFERRED) must stay on the
        decision so voice can hang up or dial. Booking fields are still wiped
        and conversation history is kept via ``reset_for_new_task``.
        """
        reset = reset_for_new_task(state, keep_customer_info=keep_customer_info)
        terminal_stages = {
            StageEnum.COMPLETED,
            StageEnum.CANCELLED,
            StageEnum.TRANSFERRED,
        }
        stage = decision.next_stage
        if stage in terminal_stages:
            reset = reset.model_copy(update={"stage": stage})
        else:
            stage = reset.stage
        return decision.model_copy(
            update={
                "next_stage": stage,
                "next_state": reset,
            },
        )

    @staticmethod
    def merged_state(context: SessionContext, nlu_result: NluResult) -> StateSnapshot:
        state = context.state.model_copy(deep=True)
        state.booking = merged_booking(state, nlu_result)
        state.customer = merge_customer(state.customer, nlu_result)
        return state

    @staticmethod
    def resolve_stage(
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
        if state.offered_services:
            return StageEnum.OFFERING_SERVICES
        if state.offered_slots:
            return StageEnum.OFFERING_SLOTS
        if (
            action_result is not None
            and action_result.command_type
            in (ActionEnum.SEARCH_SLOTS, ActionEnum.RECOMMEND_SLOTS)
        ):
            return StageEnum.SEARCHING_SLOT
        return StageEnum.CONFIRMING

    @staticmethod
    def with_selected_slot(
        decision: DecisionSummary,
        selected_slot_id: str | None,
    ) -> DecisionSummary:
        if selected_slot_id is None:
            return decision
        return decision.model_copy(update={"selected_slot_id": selected_slot_id})
