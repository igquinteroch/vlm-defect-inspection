import base64
import io

from PIL import Image

from inspector.schemas import Severity, Verdict, VLMResult, VLMUsage
from inspector.vlm.parsing import parse_finding, unusable
from inspector.vlm.pricing import cost_usd


def _encode(image: Image.Image) -> dict:
    buf = io.BytesIO()
    image.convert("RGB").save(buf, format="JPEG", quality=95, subsampling=0)
    return {
        "type": "image",
        "source": {
            "type": "base64",
            "media_type": "image/jpeg",
            "data": base64.b64encode(buf.getvalue()).decode(),
        },
    }


def finding_schema(defect_types: list[str]) -> dict:
    """JSON schema the API enforces. The description comes first so it is written before the
    verdict it supports."""
    nullable_text = {"anyOf": [{"type": "string"}, {"type": "null"}]}
    properties = {
        "description": {"type": "string"},
        "verdict": {"type": "string", "enum": [v.value for v in Verdict]},
        "defect_type": {"anyOf": [{"type": "string", "enum": defect_types}, {"type": "null"}]},
        "location": nullable_text,
        "severity": {"type": "string", "enum": [s.value for s in Severity]},
        "confidence": {"type": "number"},
    }
    return {
        "type": "object",
        "properties": properties,
        "required": list(properties),
        "additionalProperties": False,
    }


class AnthropicVLM:
    """Claude as the VLM. Reads ANTHROPIC_API_KEY from the environment.

    Current models reject `temperature`, so replies are not repeatable (docs/decisions.md #16). No
    fallback model is configured: a report must come from the model whose results we publish.
    """

    def __init__(self, model: str, max_tokens: int = 4000, effort: str = "low"):
        import anthropic  # lazy: optional dependency

        cost_usd(model, 0, 0)  # fail now, not after a paid call, if the price is unknown
        self.client = anthropic.Anthropic(max_retries=5, timeout=60)
        self.model = model
        self.max_tokens = max_tokens  # includes thinking, which cannot be turned off
        self.effort = effort

    def inspect(
        self,
        images: list[tuple[str, Image.Image]],
        prompt: str,
        defect_types: list[str],
        shared_images: int = 0,
    ) -> VLMResult:
        content = []
        for i, (label, image) in enumerate(images, start=1):
            block = _encode(image)
            if i == shared_images:
                block["cache_control"] = {"type": "ephemeral"}
            content += [{"type": "text", "text": f"{label}:"}, block]
        content.append({"type": "text", "text": prompt})

        response = self.client.messages.create(
            model=self.model,
            max_tokens=self.max_tokens,
            output_config={
                "effort": self.effort,
                "format": {"type": "json_schema", "schema": finding_schema(defect_types)},
            },
            messages=[{"role": "user", "content": content}],
        )

        u = response.usage
        cache_read = u.cache_read_input_tokens or 0
        cache_write = u.cache_creation_input_tokens or 0
        usage = VLMUsage(
            model=self.model,
            input_tokens=u.input_tokens,
            output_tokens=u.output_tokens,
            cache_read_tokens=cache_read,
            cache_write_tokens=cache_write,
            cost_usd=cost_usd(self.model, u.input_tokens, u.output_tokens, cache_read, cache_write),
        )
        if response.stop_reason != "end_turn":  # cut off, refused or not matching the schema
            return VLMResult(finding=unusable(f"stopped with {response.stop_reason}"), usage=usage)
        text = next((b.text for b in reversed(response.content) if b.type == "text"), "")
        return VLMResult(finding=parse_finding(text, defect_types), usage=usage)
