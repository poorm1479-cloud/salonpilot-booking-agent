"""Slot selection flow while awaiting user slot choice."""

from typing import TYPE_CHECKING

from app.core.decision_engine.conditions import (
    has_explicit_cancel_request,
    has_explicit_human_request,
)
from app.core.decision_engine.policy.shared import PolicyShared
from app.core.decision_engine.rules import ConversationRule
from app.core.session_manager.context import SessionContext
from app.schemas.decision import DecisionSummary
from app.schemas.nlu import NluResult
from app.schemas.state import StateSnapshot

if TYPE_CHECKING:
    from app.core.decision_engine.policy.booking_flow import BookingFlow
    from app.core.decision_engine.policy.cancel_flow import CancelFlow


class SlotSelectionFlow:
    def __init__(
        self,
        shared: PolicyShared,
        cancel_flow: "CancelFlow",
        booking_flow: "BookingFlow",
    ) -> None:
        self._shared = shared
        self._cancel_flow = cancel_flow
        self._booking_flow = booking_flow

    def decide_while_awaiting_slot_selection(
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
            return self._cancel_flow.decide_cancel_flow(
                context,
                nlu_result,
                merged_state,
                user_text=user_text,
            )

        return self._booking_flow.decide_booking_flow(
            context,
            nlu_result,
            merged_state,
            user_text=user_text,
        )
