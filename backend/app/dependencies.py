import os
from functools import lru_cache

from app.core.actions.executor import ActionExecutor
from app.core.conversation.orchestrator import ConversationOrchestrator
from app.core.decision_engine.engine import DecisionEngine
from app.core.decision_engine.policy import DecisionPolicy
from app.core.nlu.extractor import NLUExtractor
from app.core.nlu.providers.router import NLURouterProvider
from app.core.session_manager.manager import SessionManager
from app.core.session_manager.memory_store import MemorySessionStore
from app.core.session_manager.store import SessionStore
from app.core.session_manager.supabase_store import SupabaseSessionStore
from app.core.actions.booking import BookingAction
from app.db.booking_repository import BookingRepository
from app.db.public_book_repository import PublicBookRepository
from app.db.tenant_repository import TenantRepository
from app.db.twilio_number_service import TwilioNumberService


def _session_store_backend() -> str:
    return os.getenv("SESSION_STORE_BACKEND", "supabase").strip().lower()


def create_session_store() -> SessionStore:
    backend = _session_store_backend()
    if backend == "memory":
        return MemorySessionStore()
    if backend == "supabase":
        return SupabaseSessionStore()
    raise ValueError(f"Unknown SESSION_STORE_BACKEND: {backend!r}")


@lru_cache
def get_session_manager() -> SessionManager:
    return SessionManager(store=create_session_store())


@lru_cache
def _get_nlu_extractor() -> NLUExtractor:
    return NLUExtractor(provider=NLURouterProvider())


@lru_cache
def _get_decision_engine() -> DecisionEngine:
    return DecisionEngine(policy=DecisionPolicy())


@lru_cache
def get_booking_repository() -> BookingRepository:
    return BookingRepository()


# Backward-compatible alias used by orchestrator wiring.
_get_booking_repository = get_booking_repository


@lru_cache
def _get_action_executor() -> ActionExecutor:
    return ActionExecutor(booking=BookingAction(_get_booking_repository()))


@lru_cache
def get_tenant_repository() -> TenantRepository:
    return TenantRepository()


@lru_cache
def get_public_book_repository() -> PublicBookRepository:
    return PublicBookRepository()


@lru_cache
def get_twilio_number_service() -> TwilioNumberService:
    return TwilioNumberService()

@lru_cache
def get_conversation_orchestrator() -> ConversationOrchestrator:
    return ConversationOrchestrator(
        session_manager=get_session_manager(),
        nlu_extractor=_get_nlu_extractor(),
        decision_engine=_get_decision_engine(),
        action_executor=_get_action_executor(),
    )
