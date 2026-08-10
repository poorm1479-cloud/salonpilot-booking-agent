"""Shared text heuristics used by crawl + AI extraction layers."""

from __future__ import annotations

import re

_PRICE_SIGNAL_RE = re.compile(
    r"\$\s?\d+(?:[.,]\d{2})?"
    r"|(?:USD|KRW|EUR|GBP)\s*\d+(?:[.,]\d{2})?"
    r"|\d+(?:[.,]\d{2})?\s*(?:usd|krw|won|eur|gbp)\b",
    flags=re.IGNORECASE,
)


def count_price_signals(text: str) -> int:
    """Count price-like patterns in text (English-centric heuristics)."""
    return len(_PRICE_SIGNAL_RE.findall(text or ""))


def iter_price_signal_spans(text: str) -> list[tuple[int, int]]:
    """Return (start, end) spans for each price-like match in ``text``."""
    return [(match.start(), match.end()) for match in _PRICE_SIGNAL_RE.finditer(text or "")]


def split_text_by_price_signals(text: str, target_items: int) -> list[str]:
    """Split ``text`` into windows that each contain about ``target_items`` prices.

    The first window keeps any leading header text before the first price.
    """
    body = text or ""
    if not body.strip():
        return []
    target = max(1, int(target_items))
    spans = iter_price_signal_spans(body)
    if len(spans) <= target:
        return [body.strip()]

    parts: list[str] = []
    for index in range(0, len(spans), target):
        if index == 0:
            start = 0
        else:
            start = spans[index][0]
        next_index = index + target
        end = spans[next_index][0] if next_index < len(spans) else len(body)
        part = body[start:end].strip()
        if part:
            parts.append(part)
    return parts or [body.strip()]
