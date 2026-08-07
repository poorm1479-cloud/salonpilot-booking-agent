"""Shared text heuristics used by crawl + AI extraction layers."""

from __future__ import annotations

import re

_PRICE_SIGNAL_RE = re.compile(
    r"\$\s?\d+(?:[.,]\d{2})?|\d+\s*(?:usd|krw|won)\b",
    flags=re.IGNORECASE,
)


def count_price_signals(text: str) -> int:
    """Count price-like patterns in text (English-centric heuristics)."""
    return len(_PRICE_SIGNAL_RE.findall(text or ""))
