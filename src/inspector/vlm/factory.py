from inspector.config import Settings
from inspector.vlm.base import VLMClient


def build_vlm(settings: Settings, model: str | None = None) -> VLMClient:
    """`model` overrides the default one: each product line has its own."""
    if settings.vlm_backend == "anthropic":
        from inspector.vlm.anthropic_client import AnthropicVLM

        return AnthropicVLM(
            model or settings.vlm_model, settings.vlm_max_tokens, settings.vlm_effort
        )
    from inspector.vlm.mock import MockVLM

    return MockVLM()
