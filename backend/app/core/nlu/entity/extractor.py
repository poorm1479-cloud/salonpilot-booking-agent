from typing import Any

from app.schemas.nlu import EntityResult

_ENTITY_KEYS = frozenset(
    {"service", "date", "time", "staff", "customer_name", "phone", "confirmation"}
)


class EntityExtractor:
    """Pulls entity key/value pairs from provider output."""

    def extract(self, provider_output: dict[str, Any]) -> EntityResult:
        raw_entities = provider_output.get("entities") or {}
        entities: dict[str, str] = {}

        for key, value in raw_entities.items():
            if key not in _ENTITY_KEYS:
                continue
            if value is None:
                continue
            text = str(value).strip()
            if text:
                entities[key] = text

        return EntityResult(entities=entities)
