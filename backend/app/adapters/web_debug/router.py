import logging

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status

from app.adapters.web_debug.mapper import turn_result_to_debug_response
from app.core.conversation.orchestrator import ConversationOrchestrator
from app.core.session_manager.manager import SessionManager
from app.dependencies import get_conversation_orchestrator, get_session_manager
from app.schemas.web_debug import DebugTurnRequest, DebugTurnResponse

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/debug", tags=["web_debug"])


@router.post("/turn", response_model=DebugTurnResponse)
async def debug_turn(
    request: DebugTurnRequest,
    background_tasks: BackgroundTasks,
    session_manager: SessionManager = Depends(get_session_manager),
    orchestrator: ConversationOrchestrator = Depends(get_conversation_orchestrator),
) -> DebugTurnResponse:
    session_id = request.session_id
    if session_manager.get_session(session_id) is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found",
        )

    try:
        turn_result = await orchestrator.handle_turn(
            session_id=session_id,
            user_text=request.text.strip(),
            channel="web_debug",
            background_tasks=background_tasks,
        )
    except ValueError as exc:
        if "Session not found" in str(exc):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Session not found",
            ) from exc
        logger.exception("Invalid turn request")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid turn request",
        ) from exc
    except Exception:
        logger.exception("Orchestrator failed during debug turn")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to process turn",
        )

    return turn_result_to_debug_response(turn_result)
