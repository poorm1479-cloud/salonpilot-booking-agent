import asyncio
import logging
from contextlib import asynccontextmanager

from dotenv import load_dotenv

load_dotenv()

from fastapi import FastAPI

from app.adapters.twilio import router as twilio_router
from app.adapters.web_debug import router as web_debug_router
from app.api.health import router as health_router
from app.api.session import router as session_router
from app.api.tenants import router as tenants_router
from app.api.public_book import router as public_book_router

from fastapi.middleware.cors import CORSMiddleware

logger = logging.getLogger(__name__)

PGEOCODE_WARMUP_ZIP = "10001"


def _warm_up_pgeocode() -> None:
    from app.db.timezone_resolver import resolve_timezone_from_zip

    try:
        resolve_timezone_from_zip(PGEOCODE_WARMUP_ZIP)
        logger.info("pgeocode dataset warmed up successfully")
    except Exception:
        logger.exception(
            "pgeocode warm-up failed — first real lookup may be slow",
        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Warm-up can take ~60s on a cold cache; run in a thread so /health is ready
    # immediately for deploy health checks (e.g. Railway) while the dataset loads.
    loop = asyncio.get_running_loop()
    loop.run_in_executor(None, _warm_up_pgeocode)
    yield


print("LOADED SALON AI MAIN.PY")

app = FastAPI(lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:3000",
        "http://localhost:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health_router)
app.include_router(session_router)
app.include_router(tenants_router)
app.include_router(public_book_router)
app.include_router(web_debug_router)
app.include_router(twilio_router)
