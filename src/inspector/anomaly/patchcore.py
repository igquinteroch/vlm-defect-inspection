"""PatchCore detector backed by anomalib.

One model per product category, trained with scripts/train_patchcore.py and saved under
`models/<category>/`. PatchCore only needs "good" images to fit its memory bank, which is
the realistic setting: customers rarely have many labeled defects.

NOTE: anomalib's inference API changes between major versions. Check the call below
against the version you install (`pip show anomalib`) before relying on it.
"""

from pathlib import Path

import numpy as np
from PIL import Image

from inspector.anomaly.base import AnomalyResult


class PatchCoreDetector:
    def __init__(self, models_dir: Path):
        self.models_dir = models_dir
        self._inferencers: dict[str, object] = {}

    def _get_inferencer(self, category: str):
        if category not in self._inferencers:
            from anomalib.deploy import TorchInferencer  # lazy: heavy import

            path = self.models_dir / category / "model.pt"
            if not path.exists():
                raise FileNotFoundError(
                    f"No trained model for category '{category}' at {path}. "
                    "Run scripts/train_patchcore.py first."
                )
            self._inferencers[category] = TorchInferencer(path=path, device="auto")
        return self._inferencers[category]

    def predict(self, image: Image.Image, category: str) -> AnomalyResult:
        inferencer = self._get_inferencer(category)
        prediction = inferencer.predict(image=np.asarray(image.convert("RGB")))

        amap = np.asarray(prediction.anomaly_map, dtype=np.float32).squeeze()
        # Resize the map back to the input size so bboxes line up with the original image.
        if amap.shape != (image.height, image.width):
            amap = np.asarray(
                Image.fromarray(amap).resize(image.size, Image.Resampling.BILINEAR),
                dtype=np.float32,
            )
        amap = np.clip(amap, 0.0, 1.0)
        score = float(np.asarray(prediction.pred_score).squeeze())
        return AnomalyResult(score=score, anomaly_map=amap)
