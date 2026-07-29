
from __future__ import annotations

import pytest

from app.db.timezone_resolver import TimezoneResolutionError, resolve_timezone


def test_resolve_timezone_chicago():
    assert resolve_timezone(41.8781, -87.6298) == "America/Chicago"


def test_resolve_timezone_unresolvable_raises(monkeypatch: pytest.MonkeyPatch):
    import app.db.timezone_resolver as tz_mod

    class _EmptyFinder:
        def timezone_at(self, **kwargs: float) -> None:
            return None

    monkeypatch.setattr(tz_mod, "_tf", _EmptyFinder())
    with pytest.raises(TimezoneResolutionError):
        resolve_timezone(0.0, -160.0)


def test_resolve_timezone_from_zip_chicago():
    from app.db.timezone_resolver import resolve_timezone_from_zip

    assert resolve_timezone_from_zip("60601") == "America/Chicago"


def test_resolve_timezone_from_zip_invalid_raises():
    from app.db.timezone_resolver import resolve_timezone_from_zip

    with pytest.raises(TimezoneResolutionError):
        resolve_timezone_from_zip("00000")
