from typing import Protocol

from PIL import Image

from inspector.schemas import VLMFinding


class VLMClient(Protocol):
    def inspect(
        self,
        images: list[Image.Image],
        prompt: str,
    ) -> VLMFinding: ...
