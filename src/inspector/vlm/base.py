from typing import Protocol

from PIL import Image

from inspector.schemas import VLMResult


class VLMClient(Protocol):
    def inspect(
        self,
        images: list[tuple[str, Image.Image]],
        prompt: str,
        defect_types: list[str],
        shared_images: int = 0,
    ) -> VLMResult:
        """`images` are (label, image) pairs, sent in order before the prompt.

        The first `shared_images` are identical across calls (few-shot references), so a client can
        cache them. `defect_types` are the only values allowed as defect type.
        """
        ...
