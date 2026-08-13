"""Public Book Link APIs (Browse & Pick).

page / slots / create use the anon key + SECURITY DEFINER RPCs (no service-role
table access). Chat sessions still use the elevated session path.
"""

from __future__ import annotations

import logging
import re
from datetime import date

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from postgrest.exceptions import APIError

from app.api.rate_limit import (
    check_public_book_chat_rate_limit,
    check_public_book_create_rate_limit,
    check_public_book_read_rate_limit,
)
from app.core.conversation.orchestrator import ConversationOrchestrator
from app.core.session_manager.manager import SessionManager
from app.db.public_book_repository import PublicBookRepository
from app.db.tenant_repository import PublicBookTenant, TenantRepository
from app.dependencies import (
    get_conversation_orchestrator,
    get_public_book_repository,
    get_session_manager,
    get_tenant_repository,
)
from app.schemas.public_book import (
    PublicBookPageResponse,
    PublicChatSessionResponse,
    PublicChatTurnRequest,
    PublicChatTurnResponse,
    PublicCreateBookingRequest,
    PublicCreateBookingResponse,
    PublicServiceOut,
    PublicSlotOut,
    PublicSlotsResponse,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/public/book", tags=["public-book"])

_PUBLIC_CHAT_CHANNEL = "CHAT"

_SLUG_RE = re.compile(r"^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$")
_TIME_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _plan_has_ai_assistant(plan: str | None) -> bool:
    normalized = (plan or "basic").strip().lower()
    if normalized in {"free", "basic"}:
        return False
    if normalized in {"pro", "plus", "premium", "salon"}:
        return True
    return False


def _validate_slug(slug: str) -> str:
    normalized = slug.strip().lower()
    if not _SLUG_RE.match(normalized) or not (2 <= len(normalized) <= 32):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Booking page not found",
        )
    return normalized


def _require_public_tenant(
    slug: str,
    tenant_repository: TenantRepository,
    *,
    require_ready: bool = True,
) -> PublicBookTenant:
    normalized = _validate_slug(slug)
    tenant = tenant_repository.find_public_book_tenant_by_slug(normalized)
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Booking page not found",
        )
    if require_ready and not tenant.onboarding_completed:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Booking page not found",
        )
    return tenant


def _normalize_phone(raw: str) -> str:
    digits = re.sub(r"\D", "", raw.strip())
    if len(digits) == 10:
        return f"+1{digits}"
    if len(digits) == 11 and digits.startswith("1"):
        return f"+{digits}"
    if 8 <= len(digits) <= 15:
        return f"+{digits}"
    raise HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        detail="Enter a valid phone number",
    )


def _parse_date(value: str) -> date:
    if not _DATE_RE.match(value):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="date must be YYYY-MM-DD",
        )
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Invalid date",
        ) from exc


def _normalize_time(value: str) -> str:
    trimmed = value.strip()
    if re.match(r"^\d:\d{2}$", trimmed):
        trimmed = f"0{trimmed}"
    if not _TIME_RE.match(trimmed):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="time must be HH:MM",
        )
    return trimmed


def _service_out(raw: dict) -> PublicServiceOut:
    return PublicServiceOut(
        id=str(raw["id"]),
        name=str(raw["name"]),
        duration_minutes=int(raw["duration_minutes"]),
        price_min=_optional_float(raw.get("price_min")),
        price_max=_optional_float(raw.get("price_max")),
        price_unit=str(raw["price_unit"]) if raw.get("price_unit") is not None else None,
        category=str(raw.get("category") or "General"),
        tone=str(raw["tone"]) if raw.get("tone") is not None else None,
        image_url=str(raw["image_url"]) if raw.get("image_url") is not None else None,
        image_urls=[str(url) for url in raw.get("image_urls") or []] or None,
        requires_consultation=bool(raw.get("requires_consultation") or False),
    )


def _optional_float(value: object) -> float | None:
    if value is None:
        return None
    return float(value)


@router.get(
    "/{slug}",
    response_model=PublicBookPageResponse,
    dependencies=[Depends(check_public_book_read_rate_limit)],
)
def get_public_book_page(
    slug: str,
    public_book_repository: PublicBookRepository = Depends(get_public_book_repository),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
) -> PublicBookPageResponse:
    normalized = _validate_slug(slug)
    payload = public_book_repository.get_page(normalized)
    services_raw = payload.get("services") or []
    tenant = tenant_repository.find_public_book_tenant_by_slug(normalized)
    owner_plan = (
        tenant_repository.get_owner_selected_plan(tenant.tenant_id)
        if tenant is not None
        else None
    )
    return PublicBookPageResponse(
        slug=str(payload.get("slug") or normalized),
        name=str(payload.get("name") or ""),
        address=(
            str(payload["address"]).strip()
            if payload.get("address") is not None and str(payload["address"]).strip()
            else None
        ),
        timezone=str(payload.get("timezone") or ""),
        business_hours=payload.get("business_hours")
        if isinstance(payload.get("business_hours"), dict)
        else None,
        amenities=[str(item) for item in (payload.get("amenities") or [])],
        services=[_service_out(service) for service in services_raw],
        ai_assistant_enabled=_plan_has_ai_assistant(owner_plan),
    )


@router.get(
    "/{slug}/slots",
    response_model=PublicSlotsResponse,
    dependencies=[Depends(check_public_book_read_rate_limit)],
)
def get_public_book_slots(
    slug: str,
    service_id: str = Query(..., min_length=1),
    day: str = Query(..., alias="date", min_length=10, max_length=10),
    staff_id: str | None = Query(default=None),
    public_book_repository: PublicBookRepository = Depends(get_public_book_repository),
) -> PublicSlotsResponse:
    normalized = _validate_slug(slug)
    target_date = _parse_date(day)
    payload = public_book_repository.list_slots(
        normalized,
        service_id,
        target_date,
        staff_id,
    )
    slots_raw = payload.get("slots") or []
    return PublicSlotsResponse(
        slots=[
            PublicSlotOut(
                date=str(slot["date"]),
                time=str(slot["time"]),
                staff_id=str(slot["staff_id"]),
                staff_name=str(slot["staff_name"]),
                available=bool(slot.get("available", True)),
            )
            for slot in slots_raw
        ]
    )


def _normalize_email(raw: str | None) -> str | None:
    if raw is None:
        return None
    value = raw.strip().lower()
    if not value:
        return None
    if "@" not in value or "." not in value.split("@")[-1] or len(value) > 254:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Enter a valid email address",
        )
    return value


@router.post(
    "/{slug}/bookings",
    response_model=PublicCreateBookingResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(check_public_book_create_rate_limit)],
)
def create_public_booking(
    slug: str,
    body: PublicCreateBookingRequest,
    background_tasks: BackgroundTasks,
    public_book_repository: PublicBookRepository = Depends(get_public_book_repository),
) -> PublicCreateBookingResponse:
    normalized = _validate_slug(slug)
    booking_date = _parse_date(body.date)
    booking_time = _normalize_time(body.time)
    customer_name = body.customer_name.strip()
    if not customer_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Name is required",
        )
    phone = _normalize_phone(body.customer_phone)
    customer_email = _normalize_email(body.customer_email)

    # notes intentionally unused until a public notes column exists
    _ = body.notes

    payload = public_book_repository.create_booking(
        slug=normalized,
        service_id=body.service_id,
        day=booking_date,
        time=booking_time,
        customer_name=customer_name,
        customer_phone=phone,
        staff_id=body.staff_id,
        customer_email=customer_email,
    )

    tenant_id = str(payload.get("tenant_id") or "")
    if tenant_id and customer_email:
        from app.services.booking_email import send_public_booking_email_if_enabled

        background_tasks.add_task(
            send_public_booking_email_if_enabled,
            tenant_id=tenant_id,
            customer_email=customer_email,
            customer_name=str(payload.get("customer_name") or customer_name),
            salon_name=str(payload.get("salon_name") or ""),
            service_name=str(payload["service_name"]),
            date=str(payload["date"]),
            time=str(payload["time"]),
            staff_name=str(payload["staff_name"]),
            status=str(payload["status"]),
        )

    return PublicCreateBookingResponse(
        booking_id=str(payload["booking_id"]),
        status=str(payload["status"]),
        service_name=str(payload["service_name"]),
        date=str(payload["date"]),
        time=str(payload["time"]),
        staff_name=str(payload["staff_name"]),
        customer_name=str(payload["customer_name"]),
    )


@router.post(
    "/{slug}/chat/sessions",
    response_model=PublicChatSessionResponse,
    dependencies=[Depends(check_public_book_chat_rate_limit)],
)
def create_public_chat_session(
    slug: str,
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
    session_manager: SessionManager = Depends(get_session_manager),
) -> PublicChatSessionResponse:
    tenant = _require_public_tenant(slug, tenant_repository)
    owner_plan = tenant_repository.get_owner_selected_plan(tenant.tenant_id)
    if not _plan_has_ai_assistant(owner_plan):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="AI assistant is not available on this booking page",
        )
    try:
        context = session_manager.create_session(
            tenant_id=tenant.tenant_id,
            channel="web_book",
        )
    except APIError as exc:
        if exc.code == "23503":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Booking page not found",
            ) from exc
        logger.exception("Failed to create public chat session")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not start chat",
        ) from exc
    except ValueError as exc:
        logger.exception("Invalid public chat session create")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    return PublicChatSessionResponse(session_id=context.session_id)


@router.post(
    "/{slug}/chat/turns",
    response_model=PublicChatTurnResponse,
    dependencies=[Depends(check_public_book_chat_rate_limit)],
)
async def public_chat_turn(
    slug: str,
    body: PublicChatTurnRequest,
    background_tasks: BackgroundTasks,
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
    session_manager: SessionManager = Depends(get_session_manager),
    orchestrator: ConversationOrchestrator = Depends(get_conversation_orchestrator),
) -> PublicChatTurnResponse:
    tenant = _require_public_tenant(slug, tenant_repository)
    owner_plan = tenant_repository.get_owner_selected_plan(tenant.tenant_id)
    if not _plan_has_ai_assistant(owner_plan):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="AI assistant is not available on this booking page",
        )
    session = session_manager.get_session(body.session_id)
    if session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Chat session not found",
        )
    if session.tenant_id != tenant.tenant_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Chat session not found",
        )

    try:
        turn_result = await orchestrator.handle_turn(
            session_id=body.session_id,
            user_text=body.text.strip(),
            channel=_PUBLIC_CHAT_CHANNEL,
            background_tasks=background_tasks,
        )
    except ValueError as exc:
        if "Session not found" in str(exc):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Chat session not found",
            ) from exc
        logger.exception("Invalid public chat turn")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Could not process message",
        ) from exc
    except Exception as exc:
        logger.exception("Orchestrator failed during public chat turn")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to process message",
        ) from exc

    return PublicChatTurnResponse(
        session_id=body.session_id,
        user_text=turn_result.user_input.raw_text,
        assistant_text=turn_result.message.text,
    )
