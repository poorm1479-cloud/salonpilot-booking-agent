from app.core.decision_engine.policy import DecisionPolicy
from app.core.session_manager.context import SessionContext
from app.schemas.action import ActionCommand, ActionSummary
from app.schemas.decision import DecisionSummary
from app.schemas.nlu import NluResult


class DecisionEngine:
    def __init__(self, policy: DecisionPolicy) -> None:
        self._policy = policy

    def decide(
        self,
        context: SessionContext,
        nlu_result: NluResult,
        *,
        user_text: str = "",
    ) -> DecisionSummary:
        return self._policy.decide(context, nlu_result, user_text=user_text)

    def resolve(
        self,
        context: SessionContext,
        action_command: ActionCommand,
        action_result: ActionSummary,
    ) -> DecisionSummary:
        return self._policy.resolve(context, action_command, action_result)
