"""Public Book Link APIs (Browse & Pick) — service-role backed, no RLS for anon."""

from __future__ import annotations

import logging
import re
from datetime import date, datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from postgrest.exceptions import APIError

from app.api.rate_limit import (
    check_public_book_chat_rate_limit,
    check_public_book_create_rate_limit,
    check_public_book_read_rate_limit,
)
from app.core.business_hours import resolve_day_hours
from app.core.conversation.orchestrator import ConversationOrchestrator
from app.core.session_manager.manager import SessionManager
from app.db.booking_repository import BookingRepository, SlotConflictError
from app.db.booking_time import booking_window_to_utc
from app.db.tenant_repository import PublicBookTenant, TenantRepository
from app.dependencies import (
    get_booking_repository,
    get_conversation_orchestrator,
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
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        detail="Enter a valid phone number",
    )


def _parse_date(value: str) -> date:
    if not _DATE_RE.match(value):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="date must be YYYY-MM-DD",
        )
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid date",
        ) from exc


def _normalize_time(value: str) -> str:
    trimmed = value.strip()
    if re.match(r"^\d:\d{2}$", trimmed):
        trimmed = f"0{trimmed}"
    if not _TIME_RE.match(trimmed):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="time must be HH:MM",
        )
    return trimmed


def _service_out(service) -> PublicServiceOut:
    return PublicServiceOut(
        id=service.id,
        name=service.name,
        duration_minutes=service.duration_minutes,
        price_min=service.price_min,
        price_max=service.price_max,
        price_unit=service.price_unit,
        category=service.category,
        requires_consultation=service.requires_consultation,
    )


@router.get(
    "/{slug}",
    response_model=PublicBookPageResponse,
    dependencies=[Depends(check_public_book_read_rate_limit)],
)
def get_public_book_page(
    slug: str,
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
    booking_repository: BookingRepository = Depends(get_booking_repository),
) -> PublicBookPageResponse:
    tenant = _require_public_tenant(slug, tenant_repository)
    services = booking_repository.list_active_services(tenant.tenant_id)
    if not services:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Booking page not found",
        )
    return PublicBookPageResponse(
        slug=tenant.public_slug,
        name=tenant.name,
        address=tenant.address,
        timezone=tenant.timezone,
        business_hours=tenant.business_hours,
        amenities=tenant.amenities,
        services=[_service_out(service) for service in services],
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
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
    booking_repository: BookingRepository = Depends(get_booking_repository),
) -> PublicSlotsResponse:
    tenant = _require_public_tenant(slug, tenant_repository)
    target_date = _parse_date(day)

    active = {
        s.id: s for s in booking_repository.list_active_services(tenant.tenant_id)
    }
    service = active.get(service_id)
    if service is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Service is not available",
        )

    default_staff = booking_repository.get_default_staff(tenant.tenant_id)
    if default_staff is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No staff available",
        )
    if staff_id and staff_id != default_staff.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Staff is not available",
        )
    staff = default_staff

    try:
        day_hours = resolve_day_hours(tenant.business_hours, target_date)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Business hours misconfigured",
        ) from exc

    slots = booking_repository.find_available_slots(
        tenant.tenant_id,
        staff.id,
        service.duration_minutes,
        target_date,
        staff.name,
        tenant.timezone,
        day_hours,
    )
    return PublicSlotsResponse(
        slots=[
            PublicSlotOut(
                date=slot.date,
                time=slot.time,
                staff_id=staff.id,
                staff_name=staff.name,
            )
            for slot in slots
        ]
    )


@router.post(
    "/{slug}/bookings",
    response_model=PublicCreateBookingResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(check_public_book_create_rate_limit)],
)
def create_public_booking(
    slug: str,
    body: PublicCreateBookingRequest,
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
    booking_repository: BookingRepository = Depends(get_booking_repository),
) -> PublicCreateBookingResponse:
    tenant = _require_public_tenant(slug, tenant_repository)
    booking_date = _parse_date(body.date)
    booking_time = _normalize_time(body.time)
    customer_name = body.customer_name.strip()
    if not customer_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Name is required",
        )
    phone = _normalize_phone(body.customer_phone)

    active = {
        s.id: s for s in booking_repository.list_active_services(tenant.tenant_id)
    }
    service = active.get(body.service_id)
    if service is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Service is not available",
        )

    default_staff = booking_repository.get_default_staff(tenant.tenant_id)
    if default_staff is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No staff available",
        )
    if body.staff_id and body.staff_id != default_staff.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Staff is not available",
        )
    staff = default_staff

    try:
        tz = ZoneInfo(tenant.timezone)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Tenant timezone misconfigured",
        ) from exc

    now_local = datetime.now(tz)
    start_local = datetime.strptime(
        f"{booking_date.isoformat()} {booking_time}",
        "%Y-%m-%d %H:%M",
    ).replace(tzinfo=tz)
    if start_local < now_local:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot book a time in the past",
        )

    try:
        day_hours = resolve_day_hours(tenant.business_hours, booking_date)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Business hours misconfigured",
        ) from exc
    if day_hours is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Salon is closed on this day",
        )

    available = booking_repository.find_available_slots(
        tenant.tenant_id,
        staff.id,
        service.duration_minutes,
        booking_date,
        staff.name,
        tenant.timezone,
        day_hours,
    )
    if not any(slot.time == booking_time for slot in available):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="That time is no longer available",
        )

    customer = booking_repository.get_or_create_customer(
        tenant.tenant_id,
        phone,
        customer_name,
    )
    start_utc, end_utc = booking_window_to_utc(
        booking_date.isoformat(),
        booking_time,
        service.duration_minutes,
        tenant.timezone,
    )
    try:
        record = booking_repository.create_booking(
            tenant.tenant_id,
            service.id,
            staff.id,
            customer.id,
            start_utc,
            end_utc,
        )
    except SlotConflictError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="That time is no longer available",
        ) from exc

    # notes intentionally unused until a public notes column exists
    _ = body.notes

    return PublicCreateBookingResponse(
        booking_id=record.id,
        status=record.status,
        service_name=service.name,
        date=booking_date.isoformat(),
        time=booking_time,
        staff_name=staff.name,
        customer_name=customer_name,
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
