from typing import Protocol


class ImageStorage(Protocol):
    """Where photos and heatmaps live. Keys look like "inspections/<id>/image.jpg"."""

    def put(self, key: str, data: bytes, content_type: str) -> None: ...

    def get(self, key: str) -> bytes:
        """Raises FileNotFoundError if the key does not exist."""
        ...

    def delete(self, key: str) -> None:
        """Does nothing if the key does not exist."""
        ...
