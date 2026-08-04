import logging
from typing import Literal
from zoneinfo import available_timezones

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from app.api.rate_limit import check_serpapi_search_rate_limit
from app.auth.dependencies import get_current_auth_user_id
from app.db.places_client import PlaceLookupError, fetch_place_details
from app.db.serpapi_client import PlaceSearchResult, SerpApiError, search_places
from app.db.tenant_repository import TenantCreationError, TenantRepository
from app.db.timezone_resolver import (
    TimezoneResolutionError,
    resolve_timezone,
    resolve_timezone_from_zip,
)
from app.dependencies import get_tenant_repository

router = APIRouter(tags=["tenants"])
logger = logging.getLogger(__name__)

_IANA_TIMEZONES = available_timezones()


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


@router.get("/tenants/search-places", response_model=SearchPlacesResponse)
def search_places_endpoint(
    query: str,
    _: None = Depends(check_serpapi_search_rate_limit),
) -> SearchPlacesResponse:
    if len(query.strip()) < 3:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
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


@router.get("/tenants/resolve-timezone", response_model=ResolveTimezoneResponse)
def resolve_timezone_for_zip(
    zip_code: str,
    country: str = "US",
) -> ResolveTimezoneResponse:
    try:
        timezone = resolve_timezone_from_zip(zip_code, country=country)
    except TimezoneResolutionError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    return ResolveTimezoneResponse(timezone=timezone)


@router.get("/tenants/iana-timezones", response_model=IanaTimezonesResponse)
def list_iana_timezones() -> IanaTimezonesResponse:
    return IanaTimezonesResponse(timezones=sorted(_IANA_TIMEZONES))


@router.post("/tenants", response_model=CreateTenantResponse)
def create_tenant(
    request: CreateTenantRequest,
    auth_user_id: str = Depends(get_current_auth_user_id),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
) -> CreateTenantResponse:
    timezone_source: Literal["zip_resolved", "user_override"] | None = None
    google_place_id = (request.google_place_id or "").strip() or None

    if request.place_id:
        try:
            place = fetch_place_details(request.place_id)
        except PlaceLookupError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=str(exc),
            ) from exc

        try:
            timezone = resolve_timezone(place.lat, place.lng)
        except TimezoneResolutionError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=str(exc),
            ) from exc

        display_name = (request.salon_name or place.name).strip()
        address = place.formatted_address
    elif (
        request.lat is not None
        and request.lng is not None
        and not (request.zip_code or "").strip()
    ):
        display_name = (request.salon_name or "").strip()
        address = (request.address or "").strip()
        if not display_name or not address:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    "salon_name and address are required when creating a tenant "
                    "from search coordinates"
                ),
            )

        try:
            timezone = resolve_timezone(request.lat, request.lng)
        except TimezoneResolutionError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=str(exc),
            ) from exc
    else:
        display_name = (request.salon_name or "").strip()
        address = (request.address or "").strip()
        zip_code = (request.zip_code or "").strip()
        if not display_name or not address or not zip_code:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    "place_id is required unless salon_name, address, "
                    "and zip_code are provided manually, or lat/lng from search"
                ),
            )

        try:
            auto_timezone = resolve_timezone_from_zip(zip_code)
        except TimezoneResolutionError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=str(exc),
            ) from exc

        if request.confirmed_timezone is None:
            timezone = auto_timezone
            timezone_source = "zip_resolved"
        else:
            confirmed = request.confirmed_timezone.strip()
            if confirmed not in _IANA_TIMEZONES:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"Unrecognized IANA timezone: {confirmed}",
                )
            logger.info(
                "Manual tenant timezone override: auto_resolved=%s user_confirmed=%s",
                auto_timezone,
                confirmed,
            )
            timezone = confirmed
            timezone_source = "user_override"

    if not display_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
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
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create tenant",
        ) from exc

    return CreateTenantResponse(
        tenant_id=created.tenant_id,
        name=created.name,
        address=created.address,
        timezone=created.timezone,
        staff_id=created.staff_id,
        timezone_source=timezone_source,
    )
