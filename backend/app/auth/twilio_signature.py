import logging
import os

from fastapi import HTTPException, Request, status
from twilio.request_validator import RequestValidator

logger = logging.getLogger(__name__)


def _request_url(request: Request) -> str:
    forwarded_proto = request.headers.get(
        "x-forwarded-proto",
        request.url.scheme,
    )
    forwarded_host = request.headers.get(
        "x-forwarded-host",
        request.headers.get("host", request.url.netloc),
    )
    url = f"{forwarded_proto}://{forwarded_host}{request.url.path}"
    if request.url.query:
        url = f"{url}?{request.url.query}"
    return url


async def verify_twilio_signature(request: Request) -> None:
    auth_token = os.getenv("TWILIO_AUTH_TOKEN")
    if not auth_token:
        logger.error("TWILIO_AUTH_TOKEN is not configured")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Twilio is not configured",
        )

    signature = request.headers.get("X-Twilio-Signature", "")
    form = await request.form()
    params = {key: value for key, value in form.items()}

    validator = RequestValidator(auth_token)
    if not validator.validate(_request_url(request), params, signature):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid Twilio signature",
        )
