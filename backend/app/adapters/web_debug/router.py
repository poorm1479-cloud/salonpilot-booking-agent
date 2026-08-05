import logging

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status

from app.adapters.web_debug.mapper import turn_result_to_debug_response
from app.auth.dependencies import get_current_auth_user_id
from app.core.conversation.orchestrator import ConversationOrchestrator
from app.core.session_manager.manager import SessionManager
from app.db.tenant_repository import TenantRepository
from app.dependencies import (
    get_conversation_orchestrator,
    get_session_manager,
    get_tenant_repository,
)
from app.schemas.web_debug import DebugTurnRequest, DebugTurnResponse

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/debug", tags=["web_debug"])


@router.post("/turn", response_model=DebugTurnResponse)
async def debug_turn(
    request: DebugTurnRequest,
    background_tasks: BackgroundTasks,
    auth_user_id: str = Depends(get_current_auth_user_id),
    session_manager: SessionManager = Depends(get_session_manager),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
    orchestrator: ConversationOrchestrator = Depends(get_conversation_orchestrator),
) -> DebugTurnResponse:
    session_id = request.session_id
    session = session_manager.get_session(session_id)
    if session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found",
        )
    tenant_id = session.tenant_id
    if tenant_id and not tenant_repository.is_tenant_member(auth_user_id, tenant_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this tenant",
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
