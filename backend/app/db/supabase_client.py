import logging
import os
import threading

from supabase import Client, create_client

logger = logging.getLogger(__name__)

_thread_local = threading.local()


def create_supabase_client() -> Client:
    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise RuntimeError(
            "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in the environment"
        )
    return create_client(url, key)


def create_supabase_anon_client() -> Client:
    """Anon-key client for public surfaces that must not bypass RLS/table grants.

    Call only SECURITY DEFINER RPCs explicitly granted to ``anon``.
    """
    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_ANON_KEY")
    if not url or not key:
        raise RuntimeError(
            "SUPABASE_URL and SUPABASE_ANON_KEY must be set in the environment"
        )
    return create_client(url, key)


def get_supabase_client() -> Client:
    """One httpx-backed client per OS thread (FastAPI sync route worker threads).

    The Supabase Python SDK uses a shared httpx.Client, which is not safe to use
    concurrently from multiple threads on one instance (HTTP/2 RemoteProtocolError).
    """
    client = getattr(_thread_local, "supabase_client", None)
    if client is None:
        logger.debug(
            "Created new Supabase client for thread %s",
            threading.get_ident(),
        )
        client = create_supabase_client()
        _thread_local.supabase_client = client
    return client


def get_supabase_anon_client() -> Client:
    """Thread-local anon Supabase client (same threading constraints as service role)."""
    client = getattr(_thread_local, "supabase_anon_client", None)
    if client is None:
        logger.debug(
            "Created new Supabase anon client for thread %s",
            threading.get_ident(),
        )
        client = create_supabase_anon_client()
        _thread_local.supabase_anon_client = client
    return client
