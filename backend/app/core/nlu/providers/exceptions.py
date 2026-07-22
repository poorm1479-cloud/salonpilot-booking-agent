class NLUProviderError(Exception):
    """Base error for NLU provider failures."""


class NLUProviderConfigError(NLUProviderError):
    """Missing or invalid provider configuration (e.g. API key)."""


class NLUProviderAPIError(NLUProviderError):
    """Remote LLM API failure (HTTP, rate limit, quota, etc.)."""


class NLUProviderTimeoutError(NLUProviderError):
    """LLM request timed out."""


class NLUInvalidResponseError(NLUProviderError):
    """LLM returned content that could not be parsed or validated."""
