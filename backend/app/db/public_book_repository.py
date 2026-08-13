"""Public Book RPCs via anon key (defense-in-depth; no service-role table writes)."""

from __future__ import annotations

import re
from datetime import date
from typing import Any

from fastapi import HTTPException, status
from postgrest.exceptions import APIError
from supabase import Client

from app.db.supabase_client import get_supabase_anon_client

_PB_PREFIX_RE = re.compile(r"^(PB404|PB400|PB409|PB422|PB500):(.+)$", re.DOTALL)

_HTTP_BY_PREFIX = {
    "PB404": status.HTTP_404_NOT_FOUND,
    "PB400": status.HTTP_400_BAD_REQUEST,
    "PB409": status.HTTP_409_CONFLICT,
    "PB422": status.HTTP_422_UNPROCESSABLE_CONTENT,
    "PB500": status.HTTP_500_INTERNAL_SERVER_ERROR,
}


class PublicBookRepository:
    def __init__(self, client: Client | None = None) -> None:
        self._client_override = client

    @property
    def _client(self) -> Client:
        if self._client_override is not None:
            return self._client_override
        return get_supabase_anon_client()

    def get_page(self, slug: str) -> dict[str, Any]:
        return self._rpc("get_public_book_page", {"p_slug": slug})

    def list_slots(
        self,
        slug: str,
        service_id: str,
        day: date,
        staff_id: str | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "p_slug": slug,
            "p_service_id": service_id,
            "p_date": day.isoformat(),
        }
        if staff_id:
            payload["p_staff_id"] = staff_id
        return self._rpc("list_public_book_slots", payload)

    def create_booking(
        self,
        *,
        slug: str,
        service_id: str,
        day: date,
        time: str,
        customer_name: str,
        customer_phone: str,
        staff_id: str | None = None,
        customer_email: str | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "p_slug": slug,
            "p_service_id": service_id,
            "p_date": day.isoformat(),
            "p_time": time,
            "p_customer_name": customer_name,
            "p_customer_phone": customer_phone,
        }
        if staff_id:
            payload["p_staff_id"] = staff_id
        if customer_email:
            payload["p_customer_email"] = customer_email
        return self._rpc("create_public_booking", payload)

    def _rpc(self, name: str, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            response = self._client.rpc(name, payload).execute()
        except APIError as exc:
            raise map_public_book_api_error(exc) from exc

        row = response.data
        if isinstance(row, list):
            row = row[0] if row else None
        if not isinstance(row, dict):
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Unexpected public book response",
            )
        return row


def map_public_book_api_error(exc: APIError) -> HTTPException:
    """Map SECURITY DEFINER ``PB###:`` messages (and exclusion conflicts) to HTTP."""
    message = _extract_error_text(exc)
    match = _PB_PREFIX_RE.match(message.strip())
    if match:
        prefix, detail = match.group(1), match.group(2).strip()
        return HTTPException(
            status_code=_HTTP_BY_PREFIX[prefix],
            detail=detail or "Request failed",
        )

    if exc.code == "23P01" or "no_overlapping_bookings" in message.lower():
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="That time is no longer available",
        )

    if exc.code == "22P02":
        return HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Service is not available",
        )

    return HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Public booking failed",
    )


def _extract_error_text(exc: APIError) -> str:
    parts = [exc.message or "", exc.details or "", str(exc)]
    for part in parts:
        match = _PB_PREFIX_RE.search(part)
        if match:
            return f"{match.group(1)}:{match.group(2)}"
    return exc.message or str(exc)
