import json
import logging
import re
from collections.abc import AsyncIterator
from typing import Literal
from zoneinfo import available_timezones

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.api.rate_limit import (
    check_enrichment_rate_limit,
    check_serpapi_search_rate_limit,
)
from app.auth.dependencies import get_current_auth_user_id
from app.db.places_client import PlaceLookupError, fetch_place_details
from app.db.serpapi_client import PlaceSearchResult, SerpApiError, search_places
from app.db.tenant_provisioning_lock import tenant_provisioning_lock
from app.db.tenant_repository import (
    TenantCreationError,
    TenantNotFoundError,
    TenantRepository,
    TenantUpdateError,
)
from app.schemas.public_book import (
    TenantBookLinkResponse,
    UpdatePublicSlugRequest,
    UpdatePublicSlugResponse,
)
from app.db.tenant_static_cache import (
    invalidate_onboarding_complete_cache,
    invalidate_tenant_catalog_cache,
)
from app.db.timezone_resolver import (
    TimezoneResolutionError,
    resolve_timezone,
    resolve_timezone_from_zip,
)
from app.db.twilio_number_service import (
    PhoneNumberProvisioningError,
    TwilioNumberService,
)
from app.dependencies import get_tenant_repository, get_twilio_number_service
from app.schemas.onboarding import EnrichOnboardingRequest, event_to_dict
from app.schemas.services import (
    BulkReplaceServicesRequest,
    BulkReplaceServicesResponse,
    GetBusinessHoursResponse,
    ListTenantServicesResponse,
    ServiceOut,
    UpdateBusinessHoursRequest,
    UpdateBusinessHoursResponse,
    service_create_to_rpc_payload,
)
from app.services.onboarding_enrichment import enrich_salon_onboarding_stream

router = APIRouter(tags=["tenants"])
logger = logging.getLogger(__name__)

_IANA_TIMEZONES = available_timezones()
_US_ZIP_RE = re.compile(r"\b(\d{5})(?:-\d{4})?\b")
_PUBLIC_SLUG_RE = re.compile(r"^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$")
_SLUG_EDIT_ROLES = frozenset({"owner", "manager"})


class CreateTenantRequest(BaseModel):
    place_id: str | None = None
    salon_name: str | None = None
    address: str | None = None
    zip_code: str | None = None
    confirmed_timezone: str | None = None
    lat: float | None = None
    lng: float | None = None
    google_place_id: str | None = None


class CreateTenantResponse(BaseModel):
    tenant_id: str
    name: str
    address: str
    timezone: str
    staff_id: str
    timezone_source: Literal["zip_resolved", "user_override"] | None = None


class ResolveTimezoneResponse(BaseModel):
    timezone: str


class IanaTimezonesResponse(BaseModel):
    timezones: list[str]


class SearchPlacesResponse(BaseModel):
    results: list[PlaceSearchResult]


class ProvisionPhoneNumberResponse(BaseModel):
    tenant_id: str
    twilio_phone_number: str


class GetTenantResponse(BaseModel):
    tenant_id: str
    name: str
    twilio_phone_number: str | None
    public_slug: str | None = None


def _extract_zip_from_address(address: str | None) -> str | None:
    if not address:
        return None
    match = _US_ZIP_RE.search(address)
    return match.group(1) if match else None


def provision_tenant_phone_number(
    *,
    tenant_id: str,
    name: str,
    lat: float | None,
    lng: float | None,
    zip_code: str | None,
    tenant_repository: TenantRepository,
    twilio_number_service: TwilioNumberService,
) -> str | None:
    """Purchase and persist a Twilio number for a tenant.

    Returns the purchased E.164 number, or None if already provisioned.
    Raises PhoneNumberProvisioningError / TenantUpdateError / TenantNotFoundError.
    """
    with tenant_provisioning_lock(tenant_id):
        state = tenant_repository.get_tenant_provisioning_state(tenant_id)
        if state is None:
            raise TenantNotFoundError(f"Tenant not found: {tenant_id}")
        if state.twilio_phone_number:
            return None

        provisioned = twilio_number_service.search_and_purchase_number(
            lat=lat,
            lng=lng,
            zip_code=zip_code,
            salon_name=name,
        )
        if provisioned.was_test_reuse:
            tenant_repository.release_twilio_phone_number(
                provisioned.phone_number,
                except_tenant_id=tenant_id,
            )
        claimed = tenant_repository.update_twilio_phone_number_if_unset(
            tenant_id, provisioned.phone_number
        )
        if claimed:
            return provisioned.phone_number

        # Lost a race: another writer already stored a number. Release the
        # orphaned purchase (never release a reused test number).
        if not provisioned.was_test_reuse:
            try:
                twilio_number_service.release_number(provisioned.phone_number)
            except PhoneNumberProvisioningError:
                logger.exception(
                    "Failed to release losing Twilio number %s for tenant_id=%s",
                    provisioned.phone_number,
                    tenant_id,
                )
        refreshed = tenant_repository.get_tenant_provisioning_state(tenant_id)
        if refreshed and refreshed.twilio_phone_number:
            return refreshed.twilio_phone_number
        return None


def _run_provision_tenant_phone_number_safe(
    tenant_id: str,
    name: str,
    lat: float | None,
    lng: float | None,
    zip_code: str | None,
    tenant_repository: TenantRepository,
    twilio_number_service: TwilioNumberService,
) -> None:
    try:
        provision_tenant_phone_number(
            tenant_id=tenant_id,
            name=name,
            lat=lat,
            lng=lng,
            zip_code=zip_code,
            tenant_repository=tenant_repository,
            twilio_number_service=twilio_number_service,
        )
    except PhoneNumberProvisioningError:
        logger.exception(
            "Twilio phone number provisioning failed for tenant_id=%s",
            tenant_id,
        )
    except (TenantUpdateError, TenantNotFoundError):
        logger.exception(
            "Failed to persist Twilio phone number for tenant_id=%s",
            tenant_id,
        )
    except Exception:
        logger.exception(
            "Unexpected error provisioning Twilio phone for tenant_id=%s",
            tenant_id,
        )


@router.get("/tenants/search-places", response_model=SearchPlacesResponse)
def search_places_endpoint(
    query: str,
    _auth_user_id: str = Depends(get_current_auth_user_id),
    _: None = Depends(check_serpapi_search_rate_limit),
) -> SearchPlacesResponse:
    if len(query.strip()) < 3:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="query must be at least 3 characters",
        )

    try:
        results = search_places(query)
    except SerpApiError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    return SearchPlacesResponse(results=results)


@router.post("/tenants/enrich-onboarding")
async def enrich_onboarding(
    request: EnrichOnboardingRequest,
    _auth_user_id: str = Depends(get_current_auth_user_id),
    _: None = Depends(check_enrichment_rate_limit),
) -> StreamingResponse:
    """Stream onboarding enrichment progress (Places → crawl → AI) via SSE."""

    async def event_stream() -> AsyncIterator[str]:
        try:
            async for event in enrich_salon_onboarding_stream(request):
                payload = event_to_dict(event)
                event_name = payload.get("type", "message")
                yield f"event: {event_name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
        except Exception:
            logger.exception("Unexpected enrich-onboarding stream failure")
            error_payload = {
                "type": "error",
                "message": "Enrichment failed unexpectedly. You can continue manually.",
                "recoverable": True,
            }
            yield (
                "event: error\n"
                f"data: {json.dumps(error_payload, ensure_ascii=False)}\n\n"
            )

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/tenants/resolve-timezone", response_model=ResolveTimezoneResponse)
def resolve_timezone_for_zip(
    zip_code: str,
    country: str = "US",
) -> ResolveTimezoneResponse:
    try:
        timezone = resolve_timezone_from_zip(zip_code, country=country)
    except TimezoneResolutionError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    return ResolveTimezoneResponse(timezone=timezone)


@router.get("/tenants/iana-timezones", response_model=IanaTimezonesResponse)
def list_iana_timezones() -> IanaTimezonesResponse:
    return IanaTimezonesResponse(timezones=sorted(_IANA_TIMEZONES))


@router.post("/tenants", response_model=CreateTenantResponse)
def create_tenant(
    request: CreateTenantRequest,
    background_tasks: BackgroundTasks,
    auth_user_id: str = Depends(get_current_auth_user_id),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
    twilio_number_service: TwilioNumberService = Depends(get_twilio_number_service),
) -> CreateTenantResponse:
    timezone_source: Literal["zip_resolved", "user_override"] | None = None
    google_place_id = (request.google_place_id or "").strip() or None
    provision_lat: float | None = None
    provision_lng: float | None = None
    provision_zip: str | None = None

    if request.place_id:
        try:
            place = fetch_place_details(request.place_id)
        except PlaceLookupError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=str(exc),
            ) from exc

        try:
            timezone = resolve_timezone(place.lat, place.lng)
        except TimezoneResolutionError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=str(exc),
            ) from exc

        display_name = (request.salon_name or place.name).strip()
        address = place.formatted_address
        provision_lat = place.lat
        provision_lng = place.lng
        provision_zip = _extract_zip_from_address(address) or (
            (request.zip_code or "").strip() or None
        )
    elif (
        request.lat is not None
        and request.lng is not None
        and not (request.zip_code or "").strip()
    ):
        display_name = (request.salon_name or "").strip()
        address = (request.address or "").strip()
        if not display_name or not address:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=(
                    "salon_name and address are required when creating a tenant "
                    "from search coordinates"
                ),
            )

        try:
            timezone = resolve_timezone(request.lat, request.lng)
        except TimezoneResolutionError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=str(exc),
            ) from exc

        provision_lat = request.lat
        provision_lng = request.lng
        provision_zip = _extract_zip_from_address(address)
    else:
        display_name = (request.salon_name or "").strip()
        address = (request.address or "").strip()
        zip_code = (request.zip_code or "").strip()
        if not display_name or not address or not zip_code:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=(
                    "place_id is required unless salon_name, address, "
                    "and zip_code are provided manually, or lat/lng from search"
                ),
            )

        if zip_code not in address:
            address = f"{address}, {zip_code}"

        try:
            auto_timezone = resolve_timezone_from_zip(zip_code)
        except TimezoneResolutionError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=str(exc),
            ) from exc

        if request.confirmed_timezone is None:
            timezone = auto_timezone
            timezone_source = "zip_resolved"
        else:
            confirmed = request.confirmed_timezone.strip()
            if confirmed not in _IANA_TIMEZONES:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"Unrecognized IANA timezone: {confirmed}",
                )
            logger.info(
                "Manual tenant timezone override: auto_resolved=%s user_confirmed=%s",
                auto_timezone,
                confirmed,
            )
            timezone = confirmed
            timezone_source = "user_override"

        provision_lat = request.lat
        provision_lng = request.lng
        provision_zip = zip_code

    if not display_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Salon name is required",
        )

    try:
        created = tenant_repository.create_salon_tenant(
            owner_auth_user_id=auth_user_id,
            name=display_name,
            address=address,
            timezone=timezone,
            google_place_id=google_place_id,
        )
    except TenantCreationError as exc:
        logger.exception("Failed to create tenant via create_salon_tenant RPC")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create tenant: {exc}",
        ) from exc

    background_tasks.add_task(
        _run_provision_tenant_phone_number_safe,
        created.tenant_id,
        display_name,
        provision_lat,
        provision_lng,
        provision_zip,
        tenant_repository,
        twilio_number_service,
    )

    return CreateTenantResponse(
        tenant_id=created.tenant_id,
        name=created.name,
        address=created.address,
        timezone=created.timezone,
        staff_id=created.staff_id,
        timezone_source=timezone_source,
    )


@router.get("/tenants/{tenant_id}", response_model=GetTenantResponse)
def get_tenant(
    tenant_id: str,
    auth_user_id: str = Depends(get_current_auth_user_id),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
) -> GetTenantResponse:
    if not tenant_repository.is_tenant_member(auth_user_id, tenant_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this tenant",
        )

    state = tenant_repository.get_tenant_provisioning_state(tenant_id)
    if state is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        )

    book_link = tenant_repository.get_tenant_book_link(tenant_id)
    public_slug = book_link[2] if book_link else None

    return GetTenantResponse(
        tenant_id=state.tenant_id,
        name=state.name,
        twilio_phone_number=state.twilio_phone_number,
        public_slug=public_slug,
    )


@router.get(
    "/tenants/{tenant_id}/book-link",
    response_model=TenantBookLinkResponse,
)
def get_tenant_book_link(
    tenant_id: str,
    auth_user_id: str = Depends(get_current_auth_user_id),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
) -> TenantBookLinkResponse:
    if not tenant_repository.is_tenant_member(auth_user_id, tenant_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this tenant",
        )

    book_link = tenant_repository.get_tenant_book_link(tenant_id)
    if book_link is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        )
    tenant_id_out, name, public_slug = book_link
    return TenantBookLinkResponse(
        tenant_id=tenant_id_out,
        name=name,
        public_slug=public_slug,
        book_path=f"/book/{public_slug}",
    )


@router.patch(
    "/tenants/{tenant_id}/public-slug",
    response_model=UpdatePublicSlugResponse,
)
def update_tenant_public_slug(
    tenant_id: str,
    body: UpdatePublicSlugRequest,
    auth_user_id: str = Depends(get_current_auth_user_id),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
) -> UpdatePublicSlugResponse:
    role = tenant_repository.get_member_role(auth_user_id, tenant_id)
    if role is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this tenant",
        )
    if role not in _SLUG_EDIT_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only owners and managers can change the book link",
        )

    slug = body.public_slug.strip().lower()
    if not _PUBLIC_SLUG_RE.match(slug) or not (2 <= len(slug) <= 32):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                "Slug must be 2–32 characters: lowercase letters, numbers, "
                "and hyphens (cannot start or end with a hyphen)"
            ),
        )

    try:
        saved = tenant_repository.update_public_slug(tenant_id, slug)
    except TenantNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        ) from exc
    except TenantUpdateError as exc:
        message = str(exc)
        if message == "slug_taken":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="That link is already taken",
            ) from exc
        if message == "slug_invalid":
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Invalid slug format",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to update book link",
        ) from exc

    return UpdatePublicSlugResponse(tenant_id=tenant_id, public_slug=saved)


@router.post(
    "/tenants/{tenant_id}/provision-phone-number",
    response_model=ProvisionPhoneNumberResponse,
)
def provision_phone_number(
    tenant_id: str,
    auth_user_id: str = Depends(get_current_auth_user_id),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
    twilio_number_service: TwilioNumberService = Depends(get_twilio_number_service),
) -> ProvisionPhoneNumberResponse:
    if not tenant_repository.is_tenant_member(auth_user_id, tenant_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this tenant",
        )

    state = tenant_repository.get_tenant_provisioning_state(tenant_id)
    if state is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        )
    if state.twilio_phone_number:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="phone number already provisioned",
        )

    zip_code = _extract_zip_from_address(state.address)
    try:
        phone_number = provision_tenant_phone_number(
            tenant_id=tenant_id,
            name=state.name,
            lat=None,
            lng=None,
            zip_code=zip_code,
            tenant_repository=tenant_repository,
            twilio_number_service=twilio_number_service,
        )
    except PhoneNumberProvisioningError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
    except TenantNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        ) from exc
    except TenantUpdateError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to save provisioned phone number",
        ) from exc

    if phone_number is None:
        # Race: another request provisioned between the 409 check and purchase.
        refreshed = tenant_repository.get_tenant_provisioning_state(tenant_id)
        if refreshed and refreshed.twilio_phone_number:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="phone number already provisioned",
            )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Phone number provisioning did not return a number",
        )

    return ProvisionPhoneNumberResponse(
        tenant_id=tenant_id,
        twilio_phone_number=phone_number,
    )


@router.get(
    "/tenants/{tenant_id}/services",
    response_model=ListTenantServicesResponse,
)
def list_tenant_services(
    tenant_id: str,
    auth_user_id: str = Depends(get_current_auth_user_id),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
) -> ListTenantServicesResponse:
    if not tenant_repository.is_tenant_member(auth_user_id, tenant_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this tenant",
        )

    state = tenant_repository.get_tenant_provisioning_state(tenant_id)
    if state is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        )

    rows = tenant_repository.list_services(tenant_id)
    amenities = tenant_repository.get_amenities(tenant_id)
    return ListTenantServicesResponse(
        tenant_id=tenant_id,
        services=[ServiceOut.model_validate(row) for row in rows],
        amenities=amenities,
    )


@router.post(
    "/tenants/{tenant_id}/services/bulk",
    response_model=BulkReplaceServicesResponse,
)
def bulk_replace_services(
    tenant_id: str,
    body: BulkReplaceServicesRequest,
    auth_user_id: str = Depends(get_current_auth_user_id),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
) -> BulkReplaceServicesResponse:
    if not tenant_repository.is_tenant_member(auth_user_id, tenant_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this tenant",
        )

    # duration_minutes is required on ServiceCreate — Pydantic enforces 422 for the whole body.
    payload = [service_create_to_rpc_payload(item) for item in body.services]
    try:
        result = tenant_repository.replace_services_bulk(
            tenant_id,
            payload,
            amenities=body.amenities,
        )
    except TenantUpdateError as exc:
        message = str(exc)
        if "duration_minutes is required" in message:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=message,
            ) from exc
        if "tenant not found" in message.lower():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Tenant not found",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to save services",
        ) from exc

    rows = tenant_repository.list_services(tenant_id)
    amenities = tenant_repository.get_amenities(tenant_id)
    completed_at = result.get("onboarding_completed_at")
    invalidate_tenant_catalog_cache(tenant_id)
    if completed_at is not None:
        invalidate_onboarding_complete_cache(tenant_id)
    return BulkReplaceServicesResponse(
        tenant_id=tenant_id,
        services=[ServiceOut.model_validate(row) for row in rows],
        amenities=amenities,
        onboarding_completed_at=completed_at,
    )


@router.get(
    "/tenants/{tenant_id}/business-hours",
    response_model=GetBusinessHoursResponse,
)
def get_business_hours(
    tenant_id: str,
    auth_user_id: str = Depends(get_current_auth_user_id),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
) -> GetBusinessHoursResponse:
    if not tenant_repository.is_tenant_member(auth_user_id, tenant_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this tenant",
        )

    try:
        hours = tenant_repository.get_business_hours(tenant_id)
    except TenantNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        ) from exc

    return GetBusinessHoursResponse(
        tenant_id=tenant_id,
        business_hours=hours,
    )


@router.put(
    "/tenants/{tenant_id}/business-hours",
    response_model=UpdateBusinessHoursResponse,
)
def update_business_hours(
    tenant_id: str,
    body: UpdateBusinessHoursRequest,
    auth_user_id: str = Depends(get_current_auth_user_id),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
) -> UpdateBusinessHoursResponse:
    if not tenant_repository.is_tenant_member(auth_user_id, tenant_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this tenant",
        )

    try:
        result = tenant_repository.update_business_hours(
            tenant_id,
            body.business_hours,
        )
    except TenantUpdateError as exc:
        message = str(exc)
        if "tenant not found" in message.lower():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Tenant not found",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to save business hours",
        ) from exc

    completed_at = result.get("onboarding_completed_at")
    invalidate_tenant_catalog_cache(tenant_id)
    if completed_at is not None:
        invalidate_onboarding_complete_cache(tenant_id)
    return UpdateBusinessHoursResponse(
        tenant_id=tenant_id,
        business_hours=body.business_hours,
        onboarding_completed_at=completed_at,
    )
