from dataclasses import dataclass
from typing import Protocol

import numpy as np
from PIL import Image


@dataclass
class AnomalyResult:
    score: float  # image-level anomaly score, normalized to [0, 1]
    anomaly_map: np.ndarray  # HxW float map in [0, 1], same size as the input image


class AnomalyDetector(Protocol):
    def preload_all(self) -> None:
        """Load every model and leave the detector ready for its first photo."""
        ...

    def predict(self, image: Image.Image, category: str) -> AnomalyResult: ...
