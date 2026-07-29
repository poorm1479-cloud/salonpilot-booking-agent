"""Tests for FastAPI lifespan startup (pgeocode warm-up)."""

from __future__ import annotations

from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import PGEOCODE_WARMUP_ZIP, app


@patch("app.db.timezone_resolver.resolve_timezone_from_zip", return_value="America/New_York")
def test_startup_warms_up_pgeocode(mock_resolve):
    with TestClient(app) as client:
        response = client.get("/health")
    assert response.status_code == 200
    mock_resolve.assert_called_once_with(PGEOCODE_WARMUP_ZIP)


@patch(
    "app.db.timezone_resolver.resolve_timezone_from_zip",
    side_effect=RuntimeError("simulated warm-up failure"),
)
def test_startup_survives_pgeocode_warmup_failure(mock_resolve):
    with TestClient(app) as client:
        response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    mock_resolve.assert_called_once_with(PGEOCODE_WARMUP_ZIP)
