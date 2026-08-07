from fastapi import APIRouter, Depends, HTTPException, status
from postgrest.exceptions import APIError

from app.auth.dependencies import get_current_auth_user_id
from app.core.session_manager.manager import SessionManager
from app.db.tenant_repository import TenantRepository
from app.dependencies import get_session_manager, get_tenant_repository
from app.schemas.session import CreateSessionRequest, CreateSessionResponse

router = APIRouter(tags=["sessions"])


@router.post("/sessions", response_model=CreateSessionResponse)
def create_session(
    request: CreateSessionRequest,
    auth_user_id: str = Depends(get_current_auth_user_id),
    session_manager: SessionManager = Depends(get_session_manager),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
) -> CreateSessionResponse:
    if not tenant_repository.is_tenant_member(auth_user_id, request.tenant_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this tenant",
        )
    if not tenant_repository.is_onboarding_complete(request.tenant_id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "ONBOARDING_INCOMPLETE",
                "message": (
                    "Sorry, this salon has not finished onboarding yet. "
                    "Booking is unavailable until services and business hours are confirmed."
                ),
            },
        )
    try:
        context = session_manager.create_session(tenant_id=request.tenant_id)
    except ValueError as exc:
        if "tenant_id is required" in str(exc):
            raise HTTPException(
                status_code=400,
                detail=(
                    "tenant_id is required — use /signup or paste a valid tenant ID on /debug"
                ),
            ) from exc
        raise
    except APIError as exc:
        if exc.code == "23503":
            raise HTTPException(
                status_code=400,
                detail="Tenant not found — check the tenant ID",
            ) from exc
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return CreateSessionResponse(
        session_id=context.session_id,
        stage=context.state.stage,
    )
