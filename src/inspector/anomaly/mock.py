import numpy as np
from PIL import Image

from inspector.anomaly.base import AnomalyResult


class MockDetector:
    """Deterministic stand-in used for tests and for running the API without a GPU.

    Treats the darkest pixels as anomalous and scores the image by its contrast.
    Not a real model.
    """

    def preload(self, category: str) -> None:
        pass

    def preload_all(self) -> None:
        pass

    def predict(self, image: Image.Image, category: str) -> AnomalyResult:
        gray = np.asarray(image.convert("L"), dtype=np.float32) / 255.0
        inverted = 1.0 - gray
        span = float(inverted.max() - inverted.min())
        amap = (inverted - inverted.min()) / span if span > 0 else np.zeros_like(inverted)
        return AnomalyResult(score=round(min(1.0, span * 4), 4), anomaly_map=amap)
