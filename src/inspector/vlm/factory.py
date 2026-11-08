from inspector.config import Settings
from inspector.vlm.base import VLMClient


def build_vlm(settings: Settings) -> VLMClient:
    if settings.vlm_backend == "anthropic":
        from inspector.vlm.anthropic_client import AnthropicVLM

        return AnthropicVLM(settings.vlm_model, settings.vlm_max_tokens)
    from inspector.vlm.mock import MockVLM

    return MockVLM()
