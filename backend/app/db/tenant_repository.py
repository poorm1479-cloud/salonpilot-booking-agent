from __future__ import annotations

from dataclasses import dataclass

from postgrest.exceptions import APIError
from supabase import Client

from app.db.supabase_client import get_supabase_client


class TenantCreationError(Exception):
    """Salon tenant provisioning failed in the database."""


@dataclass(frozen=True)
class CreatedTenant:
    tenant_id: str
    staff_id: str
    name: str
    address: str
    timezone: str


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
        rpc_payload: dict[str, str] = {
            "p_owner_auth_user_id": owner_auth_user_id,
            "p_name": name,
            "p_address": address,
            "p_timezone": timezone,
            "p_staff_display_name": staff_display_name,
        }
        if google_place_id:
            rpc_payload["p_google_place_id"] = google_place_id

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
