import logging

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from fastapi.responses import Response
from twilio.twiml.messaging_response import MessagingResponse

from app.adapters.twilio.mapper import (
    error_twiml,
    greeting_twiml,
    no_input_twiml,
    processing_twiml,
    turn_result_to_twiml,
)
from app.adapters.twilio.gather_retry import gather_retry_store
from app.adapters.twilio.pending_decisions import (
    pending_decisions,
    sms_turn_results,
    voice_turn_results,
)
from app.auth.twilio_signature import verify_twilio_signature
from app.core.conversation.orchestrator import ConversationOrchestrator
from app.core.session_manager.context import SessionContext
from app.core.session_manager.manager import SessionManager
from app.db.tenant_repository import TenantRepository
from app.dependencies import (
    get_conversation_orchestrator,
    get_session_manager,
    get_tenant_repository,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/twilio", tags=["twilio"])

VOICE_CHANNEL = "voice"
VOICE_GREETING = (
    "Hi! Thanks for calling — I can help you book, change, or cancel "
    "an appointment. What would you like to do?"
)
ONBOARDING_INCOMPLETE_MESSAGE = (
    "Sorry, this salon has not finished onboarding yet. "
    "Please try again later."
)
MAX_NO_INPUT_RETRIES = 2


def _twiml_xml(content: str) -> Response:
    return Response(content=content, media_type="text/xml")


def _twiml_response(message: str) -> Response:
    response = MessagingResponse()
    response.message(message)
    return Response(content=str(response), media_type="application/xml")


def _voice_session_for_call(
    session_manager: SessionManager,
    tenant_id: str,
    call_sid: str,
) -> SessionContext | None:
    return session_manager.find_active_session(tenant_id, VOICE_CHANNEL, call_sid)


@router.post("/sms")
async def sms_webhook(
    request: Request,
    background_tasks: BackgroundTasks,
    _: None = Depends(verify_twilio_signature),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
    session_manager: SessionManager = Depends(get_session_manager),
    orchestrator: ConversationOrchestrator = Depends(get_conversation_orchestrator),
) -> Response:
    form = await request.form()
    from_number = form.get("From")
    to_number = form.get("To")
    body = str(form.get("Body", "")).strip()
    message_sid = form.get("MessageSid")
    cache_key = message_sid if isinstance(message_sid, str) and message_sid else None

    if cache_key is not None:
        cached = sms_turn_results.get(cache_key)
        if cached is not None:
            return Response(content=cached, media_type="application/xml")

    if not isinstance(from_number, str) or not from_number:
        logger.warning("Twilio SMS webhook missing From number")
        return _twiml_response("Sorry, we could not process your message.")
    if not isinstance(to_number, str) or not to_number:
        logger.warning("Twilio SMS webhook missing To number")
        return _twiml_response("Sorry, we could not process your message.")

    tenant_id = tenant_repository.find_tenant_by_phone_number(to_number)
    if tenant_id is None:
        logger.warning("No tenant for Twilio number %s", to_number)
        return _twiml_response(
            "Sorry, this number is not configured for booking.",
        )

    if not tenant_repository.is_onboarding_complete(tenant_id):
        return _twiml_response(ONBOARDING_INCOMPLETE_MESSAGE)

    context = session_manager.find_or_create_session(
        tenant_id,
        channel="sms",
        external_id=from_number,
    )

    if context.turn_index == 0 and context.state.customer.phone is None:
        prefilled_state = context.state.model_copy(
            update={
                "customer": context.state.customer.model_copy(
                    update={
                        "phone": from_number,
                        "phone_confirmed": True,
                    },
                ),
            },
        )
        context = session_manager.update_state(context.session_id, prefilled_state)

    try:
        turn_result = await orchestrator.handle_turn(
            session_id=context.session_id,
            user_text=body,
            channel="sms",
            background_tasks=background_tasks,
        )
    except ValueError as exc:
        logger.exception("Invalid SMS turn for session %s", context.session_id)
        if "Session not found" in str(exc):
            return _twiml_response("Sorry, your session expired. Please try again.")
        return _twiml_response("Sorry, we could not process your message.")
    except Exception:
        logger.exception("Orchestrator failed during SMS turn")
        return _twiml_response("Sorry, something went wrong. Please try again later.")

    response = MessagingResponse()
    response.message(turn_result.message.text)
    content = str(response)
    if cache_key is not None:
        sms_turn_results.set(cache_key, content)
    return Response(content=content, media_type="application/xml")


@router.post("/voice")
async def voice_start(
    request: Request,
    _: None = Depends(verify_twilio_signature),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
    session_manager: SessionManager = Depends(get_session_manager),
) -> Response:
    form = await request.form()
    from_number = form.get("From")
    to_number = form.get("To")
    call_sid = form.get("CallSid")

    if not isinstance(from_number, str) or not from_number:
        logger.warning("Twilio voice webhook missing From number")
        return _twiml_xml(error_twiml("Sorry, we couldn't start your call."))
    if not isinstance(to_number, str) or not to_number:
        logger.warning("Twilio voice webhook missing To number")
        return _twiml_xml(error_twiml("Sorry, we couldn't start your call."))
    if not isinstance(call_sid, str) or not call_sid:
        logger.warning("Twilio voice webhook missing CallSid")
        return _twiml_xml(error_twiml("Sorry, we couldn't start your call."))

    tenant_id = tenant_repository.find_tenant_by_phone_number(to_number)
    if tenant_id is None:
        logger.warning("No tenant for Twilio number %s", to_number)
        return _twiml_xml(
            error_twiml("Sorry, this number is not configured for booking."),
        )

    if not tenant_repository.is_onboarding_complete(tenant_id):
        return _twiml_xml(error_twiml(ONBOARDING_INCOMPLETE_MESSAGE))

    session_manager.find_or_create_session(
        tenant_id,
        channel=VOICE_CHANNEL,
        external_id=call_sid,
        initial_customer={"phone": from_number, "phone_confirmed": True},
    )
    gather_retry_store.reset(call_sid)

    response = _twiml_xml(greeting_twiml(VOICE_GREETING))
    logger.warning(f"[VOICE RESPONSE] {str(response)}")
    return response


@router.post("/voice/gather")
async def voice_gather(
    request: Request,
    background_tasks: BackgroundTasks,
    _: None = Depends(verify_twilio_signature),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
    session_manager: SessionManager = Depends(get_session_manager),
    orchestrator: ConversationOrchestrator = Depends(get_conversation_orchestrator),
) -> Response:
    form = await request.form()
    logger.warning(f"[GATHER HIT] CallSid={form.get('CallSid')}, "
                   f"SpeechResult={form.get('SpeechResult')!r}")
    call_sid = form.get("CallSid")
    to_number = form.get("To")
    speech_result = form.get("SpeechResult")
    speech_text = str(speech_result).strip() if speech_result is not None else ""

    if not isinstance(call_sid, str) or not call_sid:
        return _twiml_xml(error_twiml("Sorry, we couldn't verify your call details."))
    if not isinstance(to_number, str) or not to_number:
        return _twiml_xml(error_twiml("Sorry, we couldn't verify your call details."))

    tenant_id = tenant_repository.find_tenant_by_phone_number(to_number)
    if tenant_id is None:
        return _twiml_xml(error_twiml("Sorry, we couldn't find this service."))

    context = _voice_session_for_call(session_manager, tenant_id, call_sid)
    if context is None:
        return _twiml_xml(
            error_twiml("Sorry, we couldn't find your call session. Please call again."),
        )

    if not speech_text:
        retry_count = gather_retry_store.increment(call_sid)
        return _twiml_xml(
            no_input_twiml(retry_count, max_retries=MAX_NO_INPUT_RETRIES),
        )

    gather_retry_store.reset(call_sid)

    try:
        decided = await orchestrator.prepare_decided_turn(
            context.session_id,
            speech_text,
            VOICE_CHANNEL,
        )
    except ValueError:
        logger.exception("Voice gather failed for session %s", context.session_id)
        return _twiml_xml(error_twiml("Sorry, something went wrong while processing your request."))
    except Exception:
        logger.exception("Orchestrator failed during voice gather")
        return _twiml_xml(error_twiml("Sorry, a temporary error occurred. Please try again."))

    if decided.decision.action_command is not None:
        pending_decisions.put(
            context.session_id,
            decision=decided.decision,
            channel=VOICE_CHANNEL,
            user_text=decided.user_text,
            nlu_result=decided.nlu_result,
            context=decided.context,
            merged_context=decided.merged_context,
        )
        return _twiml_xml(processing_twiml())

    try:
        turn_result = await orchestrator.execute_decided_turn(
            context.session_id,
            decided.decision,
            VOICE_CHANNEL,
            background_tasks=background_tasks,
            user_text=decided.user_text,
            nlu_result=decided.nlu_result,
            context=decided.context,
            merged_context=decided.merged_context,
            session_load_ms=decided.session_load_ms,
            nlu_ms=decided.nlu_ms,
            decision_ms=decided.decision_ms,
            decide_started=decided.decide_started,
        )
    except Exception:
        logger.exception("Voice gather execute failed for session %s", context.session_id)
        return _twiml_xml(error_twiml("Sorry, something went wrong while processing your request."))

    transfer_phone = None
    if context.tenant_id:
        transfer_phone = tenant_repository.get_transfer_phone_number(context.tenant_id)

    return _twiml_xml(
        turn_result_to_twiml(
            turn_result,
            transfer_phone_number=transfer_phone,
        ),
    )


@router.post("/voice/process")
async def voice_process(
    request: Request,
    background_tasks: BackgroundTasks,
    _: None = Depends(verify_twilio_signature),
    tenant_repository: TenantRepository = Depends(get_tenant_repository),
    session_manager: SessionManager = Depends(get_session_manager),
    orchestrator: ConversationOrchestrator = Depends(get_conversation_orchestrator),
) -> Response:
    form = await request.form()
    call_sid = form.get("CallSid")
    to_number = form.get("To")

    if not isinstance(call_sid, str) or not call_sid:
        return _twiml_xml(error_twiml("Sorry, we couldn't verify your call details."))
    if not isinstance(to_number, str) or not to_number:
        return _twiml_xml(error_twiml("Sorry, we couldn't verify your call details."))

    tenant_id = tenant_repository.find_tenant_by_phone_number(to_number)
    if tenant_id is None:
        return _twiml_xml(error_twiml("Sorry, we couldn't find this service."))

    context = _voice_session_for_call(session_manager, tenant_id, call_sid)
    if context is None:
        return _twiml_xml(
            error_twiml("Sorry, we couldn't find your call session. Please call again."),
        )

    # Prefer a fresh pending decision over any cached TwiML. Caching exists only
    # for Twilio webhook retries of the *same* process after execute succeeded;
    # checking cache first caused later turns (e.g. SEARCH_SLOTS) to replay an
    # earlier response such as "Which service would you like to book?".
    pending = pending_decisions.pop(context.session_id)
    if pending is None:
        cached = voice_turn_results.get(context.session_id)
        if cached is not None:
            return _twiml_xml(cached)
        return _twiml_xml(
            error_twiml("Sorry, we couldn't find your pending request. Please try again."),
        )

    try:
        turn_result = await orchestrator.execute_decided_turn(
            context.session_id,
            pending.decision,
            pending.channel,
            background_tasks=background_tasks,
            user_text=pending.user_text,
            nlu_result=pending.nlu_result,
            context=pending.context,
            merged_context=pending.merged_context,
        )
    except Exception:
        logger.exception("Voice process failed for session %s", context.session_id)
        return _twiml_xml(error_twiml("Sorry, something went wrong while processing your request."))

    transfer_phone = tenant_repository.get_transfer_phone_number(tenant_id)
    twiml = turn_result_to_twiml(
        turn_result,
        transfer_phone_number=transfer_phone,
    )
    voice_turn_results.set(context.session_id, twiml)
    return _twiml_xml(twiml)

