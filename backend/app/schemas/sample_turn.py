"""Sample TurnResult for manual schema verification."""

from app.schemas import (
    ActionEnum,
    ActionSummary,
    AssistantMessage,
    BookingState,
    ChannelEnum,
    CustomerState,
    DecisionSummary,
    DecisionType,
    EntityValue,
    IntentEnum,
    NluResult,
    StageEnum,
    StateSnapshot,
    PerformanceMetrics,
    TurnMeta,
    TurnResult,
    UserInput,
)


def sample_turn_result() -> TurnResult:
    return TurnResult(
        turn_meta=TurnMeta(
            trace_id="trace-001",
            session_id="session-abc",
            turn_index=0,
            stage_before=StageEnum.START,
            stage_after=StageEnum.COLLECTING_SERVICE,
            timestamp="2026-07-31T15:14:00Z",
        ),
        user_input=UserInput(
            raw_text="I'd like to book a haircut",
            channel=ChannelEnum.WEB_DEBUG,
        ),
        nlu=NluResult(
            intent=IntentEnum.BOOK_APPOINTMENT,
            confidence=0.92,
            entities={
                "service": EntityValue(
                    raw_text="haircut",
                    resolved="haircut",
                    confidence=0.88,
                ),
            },
        ),
        decision=DecisionSummary(
            decision_type=DecisionType.EXECUTE_ACTION,
            reason="User wants to book; need service confirmation",
            had_action=True,
        ),
        action=ActionSummary(
            command_type=ActionEnum.ASK_SERVICE,
            input={"prompt": "Which service?"},
            success=True,
            result_summary={"asked": True},
            duration_ms=12,
            error=None,
        ),
        state=StateSnapshot(
            stage=StageEnum.COLLECTING_SERVICE,
            booking=BookingState(service=None, date=None, time=None, staff=None),
            customer=CustomerState(id=None, name=None, phone=None),
            offered_slots=[],
            selected_slot_id=None,
        ),
        message=AssistantMessage(
            role="assistant",
            text="Which service would you like to book?",
        ),
        performance=PerformanceMetrics(
            total_ms=48.2,
            session_load_ms=0.4,
            nlu_ms=12.1,
            decision_ms=0.8,
            action_ms=3.5,
            state_update_ms=0.6,
            persist_ms=1.2,
        ),
    )


if __name__ == "__main__":
    turn = sample_turn_result()
    print(turn.model_dump_json(indent=2))
