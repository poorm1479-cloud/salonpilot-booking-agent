from __future__ import annotations

from dataclasses import dataclass

from postgrest.exceptions import APIError
from supabase import Client

from app.db.supabase_client import get_supabase_client


class TenantCreationError(Exception):
    """Salon tenant provisioning failed in the database."""


class TenantUpdateError(Exception):
    """Tenant update failed in the database."""


class TenantNotFoundError(Exception):
    """Requested tenant does not exist."""


@dataclass(frozen=True)
class CreatedTenant:
    tenant_id: str
    staff_id: str
    name: str
    address: str
    timezone: str


@dataclass(frozen=True)
class TenantProvisioningState:
    tenant_id: str
    name: str
    address: str | None
    timezone: str
    twilio_phone_number: str | None
    transfer_phone_number: str | None
    google_place_id: str | None


@dataclass(frozen=True)
class PublicBookTenant:
    tenant_id: str
    name: str
    address: str | None
    timezone: str
    public_slug: str
    business_hours: dict | None
    amenities: list[str]
    onboarding_completed: bool


class TenantRepository:
    def __init__(self, client: Client | None = None) -> None:
        self._client_override = client

    @property
    def _client(self) -> Client:
        if self._client_override is not None:
            return self._client_override
        return get_supabase_client()

    def is_tenant_member(self, auth_user_id: str, tenant_id: str) -> bool:
        response = (
            self._client.table("tenant_members")
            .select("id")
            .eq("tenant_id", tenant_id)
            .eq("auth_user_id", auth_user_id)
            .limit(1)
            .execute()
        )
        return bool(response.data)

    def find_tenant_by_phone_number(self, twilio_number: str) -> str | None:
        from app.db.tenant_static_cache import get_cached_tenant_id_for_phone

        def _load() -> str | None:
            response = (
                self._client.table("tenants")
                .select("id")
                .eq("twilio_phone_number", twilio_number)
                .limit(1)
                .execute()
            )
            rows = response.data or []
            if not rows:
                return None
            tenant_id = rows[0].get("id")
            return str(tenant_id) if tenant_id else None

        return get_cached_tenant_id_for_phone(twilio_number, _load)

    def get_transfer_phone_number(self, tenant_id: str) -> str | None:
        response = (
            self._client.table("tenants")
            .select("transfer_phone_number")
            .eq("id", tenant_id)
            .limit(1)
            .execute()
        )
        rows = response.data or []
        if not rows:
            return None
        number = rows[0].get("transfer_phone_number")
        if number is None or str(number).strip() == "":
            return None
        return str(number)

    def get_tenant_provisioning_state(self, tenant_id: str) -> TenantProvisioningState | None:
        """Return tenant fields needed for Twilio number provisioning / retry.

        Note: tenants does not store lat/lng/zip_code — only address and related
        identity fields are available for retry fallback.
        """
        try:
            response = (
                self._client.table("tenants")
                .select(
                    "id, name, address, timezone, twilio_phone_number, "
                    "transfer_phone_number, google_place_id"
                )
                .eq("id", tenant_id)
                .limit(1)
                .execute()
            )
        except APIError as exc:
            raise TenantUpdateError(
                f"Failed to load tenant provisioning state: {exc}"
            ) from exc

        rows = response.data or []
        if not rows:
            return None

        row = rows[0]
        twilio_phone = row.get("twilio_phone_number")
        transfer_phone = row.get("transfer_phone_number")
        address = row.get("address")
        google_place_id = row.get("google_place_id")
        return TenantProvisioningState(
            tenant_id=str(row["id"]),
            name=str(row.get("name") or ""),
            address=str(address) if address is not None and str(address).strip() else None,
            timezone=str(row.get("timezone") or ""),
            twilio_phone_number=(
                str(twilio_phone)
                if twilio_phone is not None and str(twilio_phone).strip()
                else None
            ),
            transfer_phone_number=(
                str(transfer_phone)
                if transfer_phone is not None and str(transfer_phone).strip()
                else None
            ),
            google_place_id=(
                str(google_place_id)
                if google_place_id is not None and str(google_place_id).strip()
                else None
            ),
        )

    def update_twilio_phone_number(self, tenant_id: str, phone_number: str) -> None:
        from app.db.tenant_static_cache import (
            invalidate_tenant_phone_cache,
            invalidate_tenant_phone_cache_for_tenant,
        )

        try:
            response = (
                self._client.table("tenants")
                .update({"twilio_phone_number": phone_number})
                .eq("id", tenant_id)
                .execute()
            )
        except APIError as exc:
            raise TenantUpdateError(
                f"Failed to update twilio_phone_number: {exc}"
            ) from exc

        rows = response.data or []
        if not rows:
            raise TenantNotFoundError(f"Tenant not found: {tenant_id}")

        invalidate_tenant_phone_cache_for_tenant(tenant_id)
        invalidate_tenant_phone_cache(phone_number)

    def update_twilio_phone_number_if_unset(
        self, tenant_id: str, phone_number: str
    ) -> bool:
        """Set twilio_phone_number only when currently null. Returns True if updated."""
        from app.db.tenant_static_cache import (
            invalidate_tenant_phone_cache,
            invalidate_tenant_phone_cache_for_tenant,
        )

        try:
            response = (
                self._client.table("tenants")
                .update({"twilio_phone_number": phone_number})
                .eq("id", tenant_id)
                .is_("twilio_phone_number", "null")
                .execute()
            )
        except APIError as exc:
            raise TenantUpdateError(
                f"Failed to update twilio_phone_number: {exc}"
            ) from exc

        rows = response.data or []
        if not rows:
            return False

        invalidate_tenant_phone_cache_for_tenant(tenant_id)
        invalidate_tenant_phone_cache(phone_number)
        return True

    def release_twilio_phone_number(
        self, phone_number: str, except_tenant_id: str
    ) -> None:
        """Clear phone_number from other tenants so except_tenant_id can claim it."""
        from app.db.tenant_static_cache import invalidate_tenant_phone_cache

        try:
            (
                self._client.table("tenants")
                .update({"twilio_phone_number": None})
                .eq("twilio_phone_number", phone_number)
                .neq("id", except_tenant_id)
                .execute()
            )
        except APIError as exc:
            raise TenantUpdateError(
                f"Failed to release twilio_phone_number: {exc}"
            ) from exc

        invalidate_tenant_phone_cache(phone_number)

    def create_salon_tenant(
        self,
        *,
        owner_auth_user_id: str,
        name: str,
        address: str,
        timezone: str,
        staff_display_name: str = "Owner",
        google_place_id: str | None = None,
    ) -> CreatedTenant:
        # Always send p_google_place_id so PostgREST resolves the single
        # 6-argument create_salon_tenant signature (avoids PGRST203 overload).
        rpc_payload: dict[str, str | None] = {
            "p_owner_auth_user_id": owner_auth_user_id,
            "p_name": name,
            "p_address": address,
            "p_timezone": timezone,
            "p_staff_display_name": staff_display_name,
            "p_google_place_id": google_place_id,
        }

        try:
            response = self._client.rpc(
                "create_salon_tenant",
                rpc_payload,
            ).execute()
        except APIError as exc:
            raise TenantCreationError(str(exc)) from exc

        if not response.data:
            raise TenantCreationError("create_salon_tenant returned no data")

        row = response.data
        if isinstance(row, list):
            if not row:
                raise TenantCreationError("create_salon_tenant returned empty list")
            row = row[0]

        if not isinstance(row, dict):
            raise TenantCreationError("Unexpected create_salon_tenant response shape")

        tenant_id = row.get("tenant_id")
        staff_id = row.get("staff_id")
        if not tenant_id or not staff_id:
            raise TenantCreationError("create_salon_tenant missing tenant_id or staff_id")

        return CreatedTenant(
            tenant_id=str(tenant_id),
            staff_id=str(staff_id),
            name=name,
            address=address,
            timezone=timezone,
        )

    def is_onboarding_complete(self, tenant_id: str) -> bool:
        from app.db.tenant_static_cache import get_cached_onboarding_complete

        def _load() -> bool:
            response = (
                self._client.table("tenants")
                .select("onboarding_completed_at")
                .eq("id", tenant_id)
                .maybe_single()
                .execute()
            )
            row = response.data
            if not row:
                return False
            return row.get("onboarding_completed_at") is not None

        return get_cached_onboarding_complete(tenant_id, _load)

    def get_onboarding_completed_at(self, tenant_id: str) -> str | None:
        response = (
            self._client.table("tenants")
            .select("onboarding_completed_at")
            .eq("id", tenant_id)
            .maybe_single()
            .execute()
        )
        row = response.data
        if not row:
            return None
        value = row.get("onboarding_completed_at")
        return str(value) if value is not None else None

    def list_services(self, tenant_id: str) -> list[dict]:
        # TODO: services.price column is now unused; drop in a future migration once confirmed safe
        response = (
            self._client.table("services")
            .select(
                "id, tenant_id, name, duration_minutes, price, price_min, price_max, "
                "price_unit, category, tone, image_url, image_urls, service_type, requires_consultation, "
                "included_items, source, is_active, created_at"
            )
            .eq("tenant_id", tenant_id)
            .order("created_at")
            .execute()
        )
        return list(response.data or [])

    def get_amenities(self, tenant_id: str) -> list[str]:
        response = (
            self._client.table("tenants")
            .select("amenities")
            .eq("id", tenant_id)
            .maybe_single()
            .execute()
        )
        row = response.data
        if not row:
            return []
        amenities = row.get("amenities") or []
        return [str(item) for item in amenities]

    def get_business_hours(self, tenant_id: str) -> dict | None:
        """Return tenants.business_hours JSONB, or raise if tenant missing.

        Distinguishes missing tenant (TenantNotFoundError) from a null/empty
        business_hours column (returns None or dict).
        """
        response = (
            self._client.table("tenants")
            .select("id, business_hours")
            .eq("id", tenant_id)
            .maybe_single()
            .execute()
        )
        row = response.data
        if not row:
            raise TenantNotFoundError(f"Tenant not found: {tenant_id}")
        hours = row.get("business_hours")
        if hours is None:
            return None
        if not isinstance(hours, dict):
            return None
        return hours

    def replace_services_bulk(
        self,
        tenant_id: str,
        services: list[dict],
        amenities: list[str] | None = None,
    ) -> dict:
        """Replace all services for a tenant in one RPC transaction."""
        try:
            response = self._client.rpc(
                "replace_tenant_services",
                {
                    "p_tenant_id": tenant_id,
                    "p_services": services,
                    "p_amenities": amenities or [],
                },
            ).execute()
        except APIError as exc:
            raise TenantUpdateError(f"Failed to replace services: {exc}") from exc

        row = response.data
        if isinstance(row, list):
            row = row[0] if row else None
        if not isinstance(row, dict):
            raise TenantUpdateError("replace_tenant_services returned unexpected data")
        return row

    def update_business_hours(
        self,
        tenant_id: str,
        business_hours: dict,
    ) -> dict:
        try:
            response = self._client.rpc(
                "update_tenant_business_hours",
                {
                    "p_tenant_id": tenant_id,
                    "p_business_hours": business_hours,
                },
            ).execute()
        except APIError as exc:
            raise TenantUpdateError(f"Failed to update business hours: {exc}") from exc

        row = response.data
        if isinstance(row, list):
            row = row[0] if row else None
        if not isinstance(row, dict):
            raise TenantUpdateError(
                "update_tenant_business_hours returned unexpected data"
            )
        return row

    def get_member_role(self, auth_user_id: str, tenant_id: str) -> str | None:
        response = (
            self._client.table("tenant_members")
            .select("role")
            .eq("tenant_id", tenant_id)
            .eq("auth_user_id", auth_user_id)
            .limit(1)
            .execute()
        )
        rows = response.data or []
        if not rows:
            return None
        role = rows[0].get("role")
        return str(role) if role else None

    def get_tenant_book_link(self, tenant_id: str) -> tuple[str, str, str] | None:
        """Return (tenant_id, name, public_slug) or None."""
        response = (
            self._client.table("tenants")
            .select("id, name, public_slug")
            .eq("id", tenant_id)
            .maybe_single()
            .execute()
        )
        row = response.data
        if not row:
            return None
        slug = row.get("public_slug")
        if slug is None or not str(slug).strip():
            return None
        return (str(row["id"]), str(row.get("name") or ""), str(slug).strip())

    def find_public_book_tenant_by_slug(self, slug: str) -> PublicBookTenant | None:
        trimmed = slug.strip().lower()
        if not trimmed:
            return None
        response = (
            self._client.table("tenants")
            .select(
                "id, name, address, timezone, public_slug, business_hours, "
                "amenities, onboarding_completed_at"
            )
            .ilike("public_slug", trimmed)
            .limit(1)
            .execute()
        )
        rows = response.data or []
        if not rows:
            return None
        row = rows[0]
        hours = row.get("business_hours")
        if hours is not None and not isinstance(hours, dict):
            hours = None
        if hours == {}:
            hours = None
        amenities_raw = row.get("amenities") or []
        address_raw = row.get("address")
        address = (
            str(address_raw).strip()
            if address_raw is not None and str(address_raw).strip()
            else None
        )
        return PublicBookTenant(
            tenant_id=str(row["id"]),
            name=str(row.get("name") or ""),
            address=address,
            timezone=str(row.get("timezone") or ""),
            public_slug=str(row.get("public_slug") or ""),
            business_hours=hours,
            amenities=[str(item) for item in amenities_raw],
            onboarding_completed=row.get("onboarding_completed_at") is not None,
        )

    def get_owner_selected_plan(self, tenant_id: str) -> str | None:
        member_response = (
            self._client.table("tenant_members")
            .select("auth_user_id")
            .eq("tenant_id", tenant_id)
            .eq("role", "owner")
            .limit(1)
            .execute()
        )
        members = member_response.data or []
        if not members:
            return None
        owner_id = members[0].get("auth_user_id")
        if not owner_id:
            return None
        profile_response = (
            self._client.table("profiles")
            .select("selected_plan")
            .eq("id", str(owner_id))
            .limit(1)
            .execute()
        )
        profiles = profile_response.data or []
        if not profiles:
            return None
        plan = profiles[0].get("selected_plan")
        return str(plan) if plan is not None else None

    def update_public_slug(self, tenant_id: str, public_slug: str) -> str:
        try:
            response = (
                self._client.table("tenants")
                .update({"public_slug": public_slug})
                .eq("id", tenant_id)
                .execute()
            )
        except APIError as exc:
            message = str(exc)
            if exc.code == "23505" or "tenants_public_slug_lower_uidx" in message:
                raise TenantUpdateError("slug_taken") from exc
            if "tenants_public_slug_format_chk" in message:
                raise TenantUpdateError("slug_invalid") from exc
            raise TenantUpdateError(f"Failed to update public_slug: {exc}") from exc

        rows = response.data or []
        if not rows:
            raise TenantNotFoundError(f"Tenant not found: {tenant_id}")
        return str(rows[0]["public_slug"])
