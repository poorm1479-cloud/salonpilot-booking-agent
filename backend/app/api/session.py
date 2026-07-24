from fastapi import APIRouter, Depends, HTTPException
from postgrest.exceptions import APIError

from app.core.session_manager.manager import SessionManager
from app.dependencies import get_session_manager
from app.schemas.session import CreateSessionRequest, CreateSessionResponse

router = APIRouter(tags=["sessions"])

# TODO: when POST /tenants is implemented, it must also create a default `staff`
# row linked to the owner's tenant_member_id (MVP assumes 1 stylist per tenant).


@router.post("/sessions", response_model=CreateSessionResponse)
def create_session(
    request: CreateSessionRequest,
    session_manager: SessionManager = Depends(get_session_manager),
) -> CreateSessionResponse:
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
