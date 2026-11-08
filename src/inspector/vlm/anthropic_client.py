import base64
import io

from PIL import Image

from inspector.schemas import VLMFinding
from inspector.vlm.parsing import parse_finding


def _encode(image: Image.Image) -> dict:
    buf = io.BytesIO()
    image.convert("RGB").save(buf, format="PNG")
    return {
        "type": "image",
        "source": {
            "type": "base64",
            "media_type": "image/png",
            "data": base64.b64encode(buf.getvalue()).decode(),
        },
    }


class AnthropicVLM:
    """Claude as the VLM. Reads ANTHROPIC_API_KEY from the environment."""

    def __init__(self, model: str, max_tokens: int = 600):
        import anthropic  # lazy: optional dependency

        self.client = anthropic.Anthropic()
        self.model = model
        self.max_tokens = max_tokens

    def inspect(self, images: list[Image.Image], prompt: str) -> VLMFinding:
        content = [_encode(img) for img in images] + [{"type": "text", "text": prompt}]
        response = self.client.messages.create(
            model=self.model,
            max_tokens=self.max_tokens,
            temperature=0.0,  # inspection should be as repeatable as possible
            messages=[{"role": "user", "content": content}],
        )
        text = "".join(block.text for block in response.content if block.type == "text")
        return parse_finding(text)
