import pytest

from app.core.nlu.intent.classifier import IntentClassifier
from app.schemas.enums.intent import IntentEnum


@pytest.fixture
def classifier() -> IntentClassifier:
    return IntentClassifier()


@pytest.mark.parametrize(
    "raw_intent",
    list(IntentEnum),
)
def test_classify_all_intent_enum_values(classifier: IntentClassifier, raw_intent: IntentEnum):
    result = classifier.classify({"intent": raw_intent.value, "confidence": 0.9})
    assert result.intent == raw_intent
    assert result.confidence == pytest.approx(0.9)


def test_classify_none_intent_is_unknown(classifier: IntentClassifier):
    result = classifier.classify({"confidence": 0.5})
    assert result.intent == IntentEnum.UNKNOWN
    assert result.confidence == pytest.approx(0.5)


def test_classify_unrecognized_string_is_unknown(classifier: IntentClassifier):
    result = classifier.classify({"intent": "NOT_A_REAL_INTENT", "confidence": 1.0})
    assert result.intent == IntentEnum.UNKNOWN


def test_transfer_human_reaches_enum_not_unknown(classifier: IntentClassifier):
    """Regression: old _INTENT_MAP dropped TRANSFER_HUMAN to UNKNOWN."""
    result = classifier.classify({"intent": "TRANSFER_HUMAN", "confidence": 0.88})
    assert result.intent == IntentEnum.TRANSFER_HUMAN
