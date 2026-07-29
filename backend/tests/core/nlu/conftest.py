import pytest

from app.core.nlu.providers.exceptions import NLUInvalidResponseError
from app.core.nlu.providers.llm_utils import parse_json_content, validate_llm_payload
from app.core.session_manager.context import SessionContext
from app.schemas.enums.stage import StageEnum
from app.schemas.state import BookingState, CustomerState, StateSnapshot


@pytest.fixture
def session_context() -> SessionContext:
    return SessionContext(
        session_id="test-session",
        tenant_id=None,
        turn_index=0,
        state=StateSnapshot(
            stage=StageEnum.START,
            booking=BookingState(),
            customer=CustomerState(),
            offered_slots=[],
        ),
    )
