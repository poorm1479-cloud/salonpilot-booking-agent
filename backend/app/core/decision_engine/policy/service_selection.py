"""Service selection flow while awaiting user choice among offered catalog matches."""

from typing import TYPE_CHECKING

from app.core.decision_engine import messages
from app.core.decision_engine.conditions import (
    has_date,
    has_explicit_cancel_request,
    has_explicit_human_request,
    has_time,
    resolve_offered_service_selection,
)
from app.core.decision_engine.policy.shared import PolicyShared
from app.core.decision_engine.rules import ConversationRule
from app.core.session_manager.context import SessionContext
from app.schemas.decision import DecisionSummary, DecisionType
from app.schemas.enums.stage import StageEnum
from app.schemas.nlu import NluResult
from app.schemas.state import StateSnapshot

if TYPE_CHECKING:
    from app.core.decision_engine.policy.booking_flow import BookingFlow
    from app.core.decision_engine.policy.cancel_flow import CancelFlow


class ServiceSelectionFlow:
    def __init__(
        self,
        shared: PolicyShared,
        cancel_flow: "CancelFlow",
        booking_flow: "BookingFlow",
    ) -> None:
        self._shared = shared
        self._cancel_flow = cancel_flow
        self._booking_flow = booking_flow

    def decide_while_awaiting_service_selection(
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

        offered = merged_state.offered_services
        selected = resolve_offered_service_selection(
            offered,
            nlu_result,
            user_text=user_text,
        )
        if selected is None:
            return DecisionSummary(
                decision_type=DecisionType.ASK_MORE_INFO,
                reason="Could not match user input to an offered service",
                had_action=False,
                action_command=None,
                response_prompt=messages.reselect_service_prompt(offered),
                next_stage=StageEnum.OFFERING_SERVICES,
            )

        service_name = str(selected.get("name") or "").strip()
        booking = merged_state.booking.model_copy(
            update={
                "service": service_name,
                "confirmed_service_name": service_name,
            },
        )
        merged_state = merged_state.model_copy(
            update={
                "booking": booking,
                "offered_services": [],
            },
        )

        # When date+time are already known (rare mid-flow service change), search
        # slots. Otherwise ask for date — do not auto lookup price here.
        if has_date(booking) and has_time(booking):
            decision = self._booking_flow.decide_booking_flow(
                context,
                nlu_result,
                merged_state,
                user_text=user_text,
            )
            return decision.model_copy(
                update={
                    "set_booking_service": service_name,
                    "clear_offered_services": True,
                },
            )

        return self._shared.from_rule(
            ConversationRule.ASK_DATE,
            "Service selected; date missing",
            merged_state,
        ).model_copy(
            update={
                "set_booking_service": service_name,
                "clear_offered_services": True,
            },
        )
