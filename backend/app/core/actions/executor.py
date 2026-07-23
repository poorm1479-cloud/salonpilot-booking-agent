import logging
import time
from typing import Any

from app.core.actions.booking import BookingAction
from app.core.actions.transfer import TransferAction
from app.core.session_manager.context import SessionContext
from app.schemas.action import ActionCommand, ActionErrorCode, ActionSummary
from app.schemas.enums.action import ActionEnum

logger = logging.getLogger(__name__)


class ActionExecutor:
    """Runs planned actions; does not decide what to run or mutate session state."""

    def __init__(
        self,
        booking: BookingAction | None = None,
        transfer: TransferAction | None = None,
    ) -> None:
        if booking is None:
            raise ValueError("ActionExecutor requires a BookingAction instance")
        self._booking = booking
        self._transfer = transfer or TransferAction()

    def execute(self, command: ActionCommand, context: SessionContext) -> ActionSummary:
        started = time.perf_counter()
        command_type = command.command_type
        input_data = self._build_input(command_type, context)

        if command_type in {
            ActionEnum.SEARCH_SLOTS,
            ActionEnum.CREATE_BOOKING,
            ActionEnum.FIND_CANCELABLE_BOOKING,
            ActionEnum.CANCEL_BOOKING,
        }:
            return self._booking.execute(command_type, context, input_data, started)

        try:
            result = self._dispatch(command_type, context)
        except Exception as exc:
            logger.exception("Action failed: %s", command_type)
            duration_ms = int((time.perf_counter() - started) * 1000)
            return ActionSummary(
                command_type=command_type,
                input=input_data,
                success=False,
                result_summary=None,
                duration_ms=duration_ms,
                error=type(exc).__name__,
                error_code=ActionErrorCode.SYSTEM_ERROR,
            )

        duration_ms = int((time.perf_counter() - started) * 1000)
        return ActionSummary(
            command_type=command_type,
            input=input_data,
            success=True,
            result_summary=result,
            duration_ms=duration_ms,
            error=None,
        )

    def _dispatch(self, command_type: ActionEnum, context: SessionContext) -> Any:
        if command_type == ActionEnum.SEARCH_SLOTS:
            return self._booking.search_slots(context)
        if command_type == ActionEnum.CREATE_BOOKING:
            return self._booking.create_booking(context)
        if command_type == ActionEnum.FIND_CANCELABLE_BOOKING:
            return self._booking.find_cancelable_booking_for_confirmation(context)
        if command_type == ActionEnum.CANCEL_BOOKING:
            booking_id = context.state.pending_cancel_booking_id
            return self._booking.cancel_booking(context, booking_id)
        if command_type == ActionEnum.TRANSFER_AGENT:
            return self._transfer.transfer_to_human(context)
        if command_type in {
            ActionEnum.ASK_SERVICE,
            ActionEnum.ASK_DATE,
            ActionEnum.ASK_TIME,
            ActionEnum.OFFER_SLOTS,
            ActionEnum.CONFIRM_BOOKING,
        }:
            return self._conversational_result(command_type)
        if command_type == ActionEnum.NONE:
            raise ValueError("Cannot execute ActionEnum.NONE")

        raise ValueError(f"Unsupported action command: {command_type}")

    def _conversational_result(self, command_type: ActionEnum) -> dict[str, str]:
        return {"executed": command_type.value}

    def _build_input(
        self,
        command_type: ActionEnum,
        context: SessionContext,
    ) -> dict[str, Any]:
        state = context.state
        payload: dict[str, Any] = {
            "session_id": context.session_id,
            "turn_index": context.turn_index,
        }
        if command_type in {
            ActionEnum.ASK_SERVICE,
            ActionEnum.ASK_DATE,
            ActionEnum.ASK_TIME,
            ActionEnum.SEARCH_SLOTS,
            ActionEnum.OFFER_SLOTS,
            ActionEnum.CONFIRM_BOOKING,
            ActionEnum.CREATE_BOOKING,
            ActionEnum.FIND_CANCELABLE_BOOKING,
            ActionEnum.CANCEL_BOOKING,
        }:
            payload["booking"] = state.booking.model_dump()
        if command_type == ActionEnum.TRANSFER_AGENT:
            payload["customer"] = state.customer.model_dump()
        return payload
