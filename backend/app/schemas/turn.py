# NOTE: keep in sync with shared/types/turn.ts
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.action import ActionSummary
from app.schemas.decision import DecisionSummary
from app.schemas.enums.stage import StageEnum
from app.schemas.message import AssistantMessage, UserInput
from app.schemas.nlu import NluResult
from app.schemas.state import StateSnapshot


class PerformanceMetrics(BaseModel):
    total_ms: float = Field(description="Wall-clock latency for the full handle_turn pipeline")
    session_load_ms: float
    nlu_ms: float
    nlu_groq_ms: float | None = Field(
        default=None,
        description="Deprecated alias: Groq-only timing; prefer nlu_provider_timing_ms",
    )
    nlu_provider_used: Literal["groq", "openai", "mock"] | None = Field(
        default=None,
        description="Which NLU provider produced the result for this turn",
    )
    nlu_provider_timing_ms: float | None = Field(
        default=None,
        description="Provider HTTP/call latency for the NLU step",
    )
    decision_ms: float
    action_ms: float
    state_update_ms: float
    persist_ms: float
    persist_deferred: bool = Field(
        default=False,
        description="True when session persist was scheduled after the response (not included in persist_ms)",
    )


class TurnMeta(BaseModel):
    trace_id: str
    session_id: str
    turn_index: int
    stage_before: StageEnum
    stage_after: StageEnum
    timestamp: str


class TurnResult(BaseModel):
    turn_meta: TurnMeta
    user_input: UserInput
    nlu: NluResult
    decision: DecisionSummary
    action: ActionSummary | None = None
    state: StateSnapshot
    message: AssistantMessage
    performance: PerformanceMetrics
