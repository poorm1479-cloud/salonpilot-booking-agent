import logging
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from uuid import uuid4

from starlette.background import BackgroundTasks

from app.core.actions.executor import ActionExecutor
from app.core.decision_engine.conditions import (
    booking_from_offered_slot_id,
    clear_booking_field_on_state,
    clear_offered_slot_selection,
    merge_customer,
    merged_booking,
)
from app.core.decision_engine.engine import DecisionEngine
from app.core.nlu.extractor import NLUExtractor
from app.core.session_manager.context import SessionContext
from app.core.session_manager.manager import SessionManager
from app.core.session_manager.store import TurnLogEntry
from app.schemas.action import ActionSummary
from app.schemas.decision import DecisionSummary, DecisionType
from app.schemas.enums.channel import ChannelEnum
from app.schemas.enums.stage import StageEnum
from app.schemas.enums.action import ActionEnum
from app.schemas.message import AssistantMessage, UserInput
from app.schemas.nlu import NluResult
from app.schemas.state import StateSnapshot
from app.schemas.turn import PerformanceMetrics, TurnMeta, TurnResult

logger = logging.getLogger(__name__)

_CONVERSATION_HISTORY_MAX_ITEMS = 8

# Stages where the next turn depends on persisted awaiting-selection / confirmation
# state. With voice latency deferral, deferring these lets the next gather race ahead
# of persist and skip selection/confirmation branches.
_STAGES_REQUIRING_SYNC_PERSIST: frozenset[StageEnum] = frozenset(
    {
        StageEnum.OFFERING_SLOTS,
        StageEnum.OFFERING_SERVICES,
        StageEnum.CONFIRM_CANCEL_SELECT,
        StageEnum.CONFIRM_CANCEL,
        StageEnum.CONFIRM_CANCEL_NAME,
        StageEnum.CONFIRM_BOOKING,
        StageEnum.CONFIRMING,
        StageEnum.CONFIRMING_CANCEL,
    }
)


@dataclass(frozen=True)
class _DecidedTurn:
    context: SessionContext
    merged_context: SessionContext
    user_text: str
    nlu_result: NluResult
    decision: DecisionSummary
    session_load_ms: float
    nlu_ms: float
    decision_ms: float
    decide_started: float


class ConversationOrchestrator:
    """Coordinates session load, NLU, decision, actions, state, and turn assembly."""

    def __init__(
        self,
        session_manager: SessionManager,
        nlu_extractor: NLUExtractor,
        decision_engine: DecisionEngine,
        action_executor: ActionExecutor,
    ) -> None:
        self._session_manager = session_manager
        self._nlu_extractor = nlu_extractor
        self._decision_engine = decision_engine
        self._action_executor = action_executor

    async def handle_turn(
        self,
        session_id: str,
        user_text: str,
        channel: str = "web_debug",
        background_tasks: BackgroundTasks | None = None,
    ) -> TurnResult:
        decided = await self._prepare_decided_turn(session_id, user_text, channel)
        return await self._execute_decided_turn(
            decided,
            channel,
            background_tasks=background_tasks,
        )

    async def decide_turn(
        self,
        session_id: str,
        user_text: str,
        channel: str,
    ) -> DecisionSummary:
        decided = await self.prepare_decided_turn(session_id, user_text, channel)
        return decided.decision

    async def prepare_decided_turn(
        self,
        session_id: str,
        user_text: str,
        channel: str,
    ) -> _DecidedTurn:
        return await self._prepare_decided_turn(session_id, user_text, channel)

    async def execute_decided_turn(
        self,
        session_id: str,
        decision: DecisionSummary,
        channel: str,
        background_tasks: BackgroundTasks | None = None,
        *,
        user_text: str | None = None,
        nlu_result: NluResult | None = None,
        context: SessionContext | None = None,
        merged_context: SessionContext | None = None,
        session_load_ms: float = 0.0,
        nlu_ms: float = 0.0,
        decision_ms: float = 0.0,
        decide_started: float | None = None,
    ) -> TurnResult:
        if (
            user_text is not None
            and nlu_result is not None
            and merged_context is not None
        ):
            resolved_context = (
                context if context is not None else self._load_context(session_id)
            )
            decided = _DecidedTurn(
                context=resolved_context,
                merged_context=merged_context,
                user_text=user_text,
                nlu_result=nlu_result,
                decision=decision,
                session_load_ms=session_load_ms,
                nlu_ms=nlu_ms,
                decision_ms=decision_ms,
                decide_started=decide_started or time.perf_counter(),
            )
        else:
            if user_text is None:
                raise ValueError(
                    "execute_decided_turn requires pending turn context "
                    "(user_text, nlu_result, merged_context)",
                )
            decided = await self._prepare_decided_turn(session_id, user_text, channel)
            decided = _DecidedTurn(
                context=decided.context,
                merged_context=decided.merged_context,
                user_text=decided.user_text,
                nlu_result=decided.nlu_result,
                decision=decision,
                session_load_ms=decided.session_load_ms,
                nlu_ms=decided.nlu_ms,
                decision_ms=decided.decision_ms,
                decide_started=decided.decide_started,
            )

        return await self._execute_decided_turn(
            decided,
            channel,
            background_tasks=background_tasks,
        )

    async def _prepare_decided_turn(
        self,
        session_id: str,
        user_text: str,
        channel: str,
    ) -> _DecidedTurn:
        del channel
        decide_started = time.perf_counter()

        step_start = time.perf_counter()
        context = self._load_context(session_id)
        session_load_ms = self._elapsed_ms(step_start)

        step_start = time.perf_counter()
        nlu_result = await self._nlu_extractor.extract(user_text, context)
        nlu_ms = self._elapsed_ms(step_start)

        step_start = time.perf_counter()
        decision = self._decision_engine.decide(
            context,
            nlu_result,
            user_text=user_text,
        )
        decision_ms = self._elapsed_ms(step_start)

        merged_context = self._context_with_merged_entities(context, nlu_result)
        merged_context = self._apply_customer_decision_patches(
            merged_context,
            decision,
        )
        merged_context = self._apply_booking_decision_patches(
            merged_context,
            decision,
        )

        return _DecidedTurn(
            context=context,
            merged_context=merged_context,
            user_text=user_text,
            nlu_result=nlu_result,
            decision=decision,
            session_load_ms=session_load_ms,
            nlu_ms=nlu_ms,
            decision_ms=decision_ms,
            decide_started=decide_started,
        )

    async def _execute_decided_turn(
        self,
        decided: _DecidedTurn,
        channel: str,
        background_tasks: BackgroundTasks | None = None,
    ) -> TurnResult:
        context = decided.context
        merged_context = decided.merged_context
        decision = decided.decision
        nlu_result = decided.nlu_result
        user_text = decided.user_text

        stage_before = context.state.stage
        turn_index = context.turn_index

        user_input = UserInput(
            raw_text=user_text,
            channel=self._parse_channel(channel),
        )

        action_result = None
        action_ms = 0.0
        if decision.action_command is not None:
            step_start = time.perf_counter()
            action_result = self._action_executor.execute(
                decision.action_command,
                merged_context,
            )
            action_ms = self._elapsed_ms(step_start)
            ran_command = decision.action_command
            decision = self._decision_engine.resolve(
                merged_context,
                ran_command,
                action_result,
            )
            # VALIDATE_SERVICE may resolve into SEARCH_SLOTS when date/time
            # are already present; SEARCH_SLOTS may resolve into CONFIRM_BOOKING
            # when the requested time is available. Run that follow-up once.
            if (
                decision.decision_type == DecisionType.EXECUTE_ACTION
                and decision.action_command is not None
                and decision.action_command.command_type != ran_command.command_type
            ):
                merged_context = self._apply_booking_decision_patches(
                    merged_context,
                    decision,
                )
                follow_up = decision.action_command
                step_start = time.perf_counter()
                action_result = self._action_executor.execute(
                    follow_up,
                    merged_context,
                )
                action_ms += self._elapsed_ms(step_start)
                decision = self._decision_engine.resolve(
                    merged_context,
                    follow_up,
                    action_result,
                )

        step_start = time.perf_counter()
        new_state = self._apply_merged_state(merged_context.state, decision)
        new_state = self._apply_create_booking_customer_id(new_state, action_result)
        state_update_ms = self._elapsed_ms(step_start)

        stage_after = new_state.stage

        text = decision.response_prompt or ""
        new_state = self._append_conversation_history(new_state, user_text, text)

        turn_log = self._build_turn_log(
            user_text=user_text,
            assistant_text=text,
            nlu_result=nlu_result,
            decision=decision,
        )

        require_sync_persist = stage_after in _STAGES_REQUIRING_SYNC_PERSIST
        if background_tasks is not None and not require_sync_persist:
            background_tasks.add_task(
                self._persist_turn_safe,
                context.session_id,
                new_state,
                turn_log=turn_log,
            )
            persist_ms = 0.0
            persist_deferred = True
        else:
            step_start = time.perf_counter()
            self._persist_turn_safe(
                context.session_id,
                new_state,
                turn_log=turn_log,
            )
            persist_ms = self._elapsed_ms(step_start)
            persist_deferred = False

        message = AssistantMessage(role="assistant", text=text)
        turn_meta = self._create_turn_meta(
            session_id=context.session_id,
            turn_index=turn_index,
            stage_before=stage_before,
            stage_after=stage_after,
        )

        total_ms = self._elapsed_ms(decided.decide_started)
        performance = PerformanceMetrics(
            total_ms=total_ms,
            session_load_ms=decided.session_load_ms,
            nlu_ms=decided.nlu_ms,
            nlu_groq_ms=(
                nlu_result.provider_timing_ms
                if nlu_result.provider_used == "groq"
                else None
            ),
            nlu_provider_used=nlu_result.provider_used,
            nlu_provider_timing_ms=nlu_result.provider_timing_ms,
            decision_ms=decided.decision_ms,
            action_ms=action_ms,
            state_update_ms=state_update_ms,
            persist_ms=persist_ms,
            persist_deferred=persist_deferred,
        )

        return TurnResult(
            turn_meta=turn_meta,
            user_input=user_input,
            nlu=nlu_result,
            decision=decision,
            action=action_result,
            state=new_state,
            message=message,
            performance=performance,
        )

    def _context_with_merged_entities(
        self,
        context: SessionContext,
        nlu_result: NluResult,
    ) -> SessionContext:
        state = context.state.model_copy(deep=True)
        state.booking = merged_booking(state, nlu_result)
        state.customer = merge_customer(state.customer, nlu_result)
        return context.model_copy(update={"state": state})

    def _apply_customer_decision_patches(
        self,
        context: SessionContext,
        decision: DecisionSummary,
    ) -> SessionContext:
        customer = context.state.customer.model_copy(deep=True)
        if decision.clear_customer_phone:
            customer = customer.model_copy(
                update={"phone": None, "phone_confirmed": False},
            )
        if decision.set_phone_confirmed is not None:
            customer = customer.model_copy(
                update={"phone_confirmed": decision.set_phone_confirmed},
            )
        if customer == context.state.customer:
            return context
        state = context.state.model_copy(update={"customer": customer})
        return context.model_copy(update={"state": state})

    def _apply_booking_decision_patches(
        self,
        context: SessionContext,
        decision: DecisionSummary,
    ) -> SessionContext:
        state = context.state
        updates: dict = {}
        if decision.set_booking_service is not None:
            service_name = decision.set_booking_service.strip()
            if service_name:
                updates["booking"] = state.booking.model_copy(
                    update={
                        "service": service_name,
                        "confirmed_service_name": service_name,
                    },
                )
        if decision.clear_offered_services:
            updates["offered_services"] = []
        if decision.offered_slots is not None:
            updates["offered_slots"] = list(decision.offered_slots)
        if decision.clear_offered_slots:
            updates["offered_slots"] = []
            # Keep selected_slot_id when this patch also selects a slot.
            if decision.selected_slot_id is None:
                updates["selected_slot_id"] = None
        if decision.selected_slot_id is not None:
            booking_base = updates.get("booking", state.booking)
            updates["selected_slot_id"] = decision.selected_slot_id
            updates["booking"] = booking_from_offered_slot_id(
                decision.selected_slot_id,
                booking_base,
            )
        if not updates:
            return context
        return context.model_copy(
            update={"state": state.model_copy(update=updates)},
        )

    def _apply_merged_state(
        self,
        merged_state: StateSnapshot,
        decision: DecisionSummary,
    ) -> StateSnapshot:
        if decision.next_state is not None:
            return decision.next_state.model_copy(deep=True)

        state = merged_state.model_copy(deep=True)
        if decision.clear_offered_slots:
            state = clear_offered_slot_selection(state)
        if decision.clear_offered_cancel_bookings:
            state = state.model_copy(update={"offered_cancel_bookings": []})
        if decision.clear_offered_services:
            state = state.model_copy(update={"offered_services": []})
        if decision.set_booking_service is not None:
            service_name = decision.set_booking_service.strip()
            if service_name:
                state = state.model_copy(
                    update={
                        "booking": state.booking.model_copy(
                            update={
                                "service": service_name,
                                "confirmed_service_name": service_name,
                            },
                        ),
                    },
                )
        if decision.clear_booking_field is not None:
            state = clear_booking_field_on_state(state, decision.clear_booking_field)
        if decision.clear_customer_phone:
            state = state.model_copy(
                update={
                    "customer": state.customer.model_copy(
                        update={"phone": None, "phone_confirmed": False},
                    ),
                },
            )
        if decision.set_phone_confirmed is not None:
            state = state.model_copy(
                update={
                    "customer": state.customer.model_copy(
                        update={"phone_confirmed": decision.set_phone_confirmed},
                    ),
                },
            )
        if decision.offered_slots is not None:
            state = state.model_copy(update={"offered_slots": decision.offered_slots})
        if decision.offered_cancel_bookings is not None:
            state = state.model_copy(
                update={"offered_cancel_bookings": decision.offered_cancel_bookings},
            )
        if decision.offered_services is not None:
            state = state.model_copy(
                update={"offered_services": decision.offered_services},
            )
        if decision.selected_slot_id is not None:
            state = state.model_copy(
                update={
                    "selected_slot_id": decision.selected_slot_id,
                    "booking": booking_from_offered_slot_id(
                        decision.selected_slot_id,
                        state.booking,
                    ),
                },
            )
        if decision.selected_cancel_booking is not None:
            selection = decision.selected_cancel_booking
            booking_updates: dict[str, str] = {}
            if selection.get("service"):
                booking_updates["service"] = selection["service"]
            if selection.get("date"):
                booking_updates["date"] = selection["date"]
            if selection.get("time"):
                booking_updates["time"] = selection["time"]
            state = state.model_copy(
                update={
                    "booking": state.booking.model_copy(update=booking_updates),
                },
            )
        if decision.next_stage is not None:
            state = state.model_copy(update={"stage": decision.next_stage})
        elif decision.decision_type == DecisionType.END:
            state = state.model_copy(update={"stage": StageEnum.COMPLETED})
        if decision.pending_cancel_booking_id is not None:
            state = state.model_copy(
                update={
                    "pending_cancel_booking_id": decision.pending_cancel_booking_id,
                },
            )
        if decision.pending_cancel_customer_name is not None:
            state = state.model_copy(
                update={
                    "pending_cancel_customer_name": decision.pending_cancel_customer_name,
                },
            )
        if decision.clear_pending_cancel:
            state = state.model_copy(
                update={
                    "pending_cancel_booking_id": None,
                    "pending_cancel_customer_name": None,
                    "cancel_name_retry_used": False,
                    "offered_cancel_bookings": [],
                },
            )
        if decision.clear_cancel_name_retry:
            state = state.model_copy(update={"cancel_name_retry_used": False})
        if decision.cancel_name_retry_used is not None:
            state = state.model_copy(
                update={"cancel_name_retry_used": decision.cancel_name_retry_used},
            )
        return state

    @staticmethod
    def _apply_create_booking_customer_id(
        state: StateSnapshot,
        action_result: ActionSummary | None,
    ) -> StateSnapshot:
        if action_result is None or not action_result.success:
            return state
        if action_result.command_type != ActionEnum.CREATE_BOOKING:
            return state
        summary = action_result.result_summary
        if not isinstance(summary, dict):
            return state
        customer_id = summary.get("customer_id")
        if customer_id is None or str(customer_id).strip() == "":
            return state
        return state.model_copy(
            update={
                "customer": state.customer.model_copy(
                    update={"id": str(customer_id)},
                ),
            },
        )

    @staticmethod
    def _append_conversation_history(
        state: StateSnapshot,
        user_text: str,
        assistant_text: str,
    ) -> StateSnapshot:
        history = list(state.conversation_history)
        history.append({"role": "user", "text": user_text})
        history.append({"role": "assistant", "text": assistant_text})
        if len(history) > _CONVERSATION_HISTORY_MAX_ITEMS:
            history = history[-_CONVERSATION_HISTORY_MAX_ITEMS:]
        return state.model_copy(update={"conversation_history": history})

    @staticmethod
    def _build_turn_log(
        *,
        user_text: str,
        assistant_text: str,
        nlu_result: NluResult,
        decision: DecisionSummary,
    ) -> TurnLogEntry:
        entities_payload = {
            key: value.model_dump(mode="json")
            for key, value in nlu_result.entities.items()
        }
        decision_action = (
            str(decision.action_command.command_type)
            if decision.action_command is not None
            else None
        )
        return TurnLogEntry(
            user_text=user_text,
            assistant_text=assistant_text,
            intent=str(nlu_result.intent),
            entities=entities_payload or None,
            decision_action=decision_action,
        )

    def _persist_turn_safe(
        self,
        session_id: str,
        state: StateSnapshot,
        *,
        turn_log: TurnLogEntry | None = None,
    ) -> None:
        try:
            self._session_manager.persist_turn(
                session_id,
                state,
                turn_log=turn_log,
            )
        except Exception:
            logger.warning(
                "persist_turn failed, retrying once for session %s",
                session_id,
                exc_info=True,
            )
            try:
                self._session_manager.persist_turn(
                    session_id,
                    state,
                    turn_log=turn_log,
                )
            except Exception:
                logger.error(
                    "persist_turn failed after retry for session %s — "
                    "session state may be stale next turn",
                    session_id,
                    exc_info=True,
                )

    def _load_context(self, session_id: str) -> SessionContext:
        context = self._session_manager.get_session(session_id)
        if context is None:
            raise ValueError(f"Session not found: {session_id}")
        return context

    def _create_turn_meta(
        self,
        session_id: str,
        turn_index: int,
        stage_before: StageEnum,
        stage_after: StageEnum,
    ) -> TurnMeta:
        return TurnMeta(
            trace_id=str(uuid4()),
            session_id=session_id,
            turn_index=turn_index,
            stage_before=stage_before,
            stage_after=stage_after,
            timestamp=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        )

    @staticmethod
    def _elapsed_ms(start: float) -> float:
        return (time.perf_counter() - start) * 1000.0

    @staticmethod
    def _parse_channel(channel: str) -> ChannelEnum:
        normalized = channel.strip().upper().replace("-", "_")
        try:
            return ChannelEnum(normalized)
        except ValueError:
            return ChannelEnum.WEB_DEBUG
