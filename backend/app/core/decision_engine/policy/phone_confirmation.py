"""Phone confirmation flow for booking and cancellation."""

from typing import TYPE_CHECKING

from app.core.decision_engine import messages
from app.core.decision_engine.conditions import (
    has_explicit_cancel_request,
    has_explicit_human_request,
    is_awaiting_phone_confirmation,
    phone_confirmation_no,
    phone_confirmation_yes,
)
from app.core.decision_engine.policy.shared import PolicyShared
from app.core.decision_engine.rules import ConversationRule
from app.core.session_manager.context import SessionContext
from app.schemas.decision import DecisionSummary, DecisionType
from app.schemas.enums.stage import StageEnum
from app.schemas.nlu import NluResult
from app.schemas.state import StateSnapshot

if TYPE_CHECKING:
    from app.core.decision_engine.policy.cancel_flow import CancelFlow


class PhoneConfirmationFlow:
    def __init__(self, shared: PolicyShared) -> None:
        self._shared = shared
        self._cancel_flow: CancelFlow | None = None

    def set_cancel_flow(self, cancel_flow: "CancelFlow") -> None:
        self._cancel_flow = cancel_flow

    def decide_while_awaiting_phone_confirmation(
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
        if has_explicit_cancel_request(user_text):
            assert self._cancel_flow is not None
            return self._cancel_flow.decide_cancel_flow(
                context,
                nlu_result,
                merged_state,
                user_text=user_text,
            )

        confirm_response = self.decide_phone_confirmation_response(
            context,
            nlu_result,
            merged_state,
        )
        assert confirm_response is not None
        return confirm_response

    def decide_phone_confirmation_response(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        merged_state: StateSnapshot,
    ) -> DecisionSummary | None:
        if not is_awaiting_phone_confirmation(context.state, merged_state):
            return None

        if "phone" in nlu_result.entities:
            if merged_state.customer.phone_format_invalid:
                return self.invalid_phone_format_decision(
                    "Corrected phone number failed format validation",
                )
            return self._shared.from_rule(
                ConversationRule.CONFIRM_BOOKING,
                "User provided corrected phone number",
                merged_state,
                set_phone_confirmed=True,
            )

        if phone_confirmation_yes(nlu_result):
            return self._shared.from_rule(
                ConversationRule.CONFIRM_BOOKING,
                "User confirmed phone number",
                merged_state,
                set_phone_confirmed=True,
            )

        if phone_confirmation_no(nlu_result):
            return self._shared.from_rule(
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
    def invalid_phone_format_decision(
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
