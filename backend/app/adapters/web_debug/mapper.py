from app.schemas.turn import TurnResult
from app.schemas.web_debug import DebugTurnResponse


def turn_result_to_debug_response(turn_result: TurnResult) -> DebugTurnResponse:
    return DebugTurnResponse.model_validate(turn_result.model_dump())
