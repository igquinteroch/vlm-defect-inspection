"""PatchCore detector backed by anomalib.

One model per product category, trained with scripts/train_patchcore.py and saved under
`models/<category>/model.pt`. PatchCore only needs "good" images to fit its memory bank,
which is the realistic setting: customers rarely have many labeled defects.

Checked against anomalib 2.7.0. Its `TorchInferencer` loads the exported `.pt` with
`torch.load(weights_only=False)`, i.e. it unpickles arbitrary code, and refuses to do so
unless `TRUST_REMOTE_CODE=1` is set. We require that opt-in explicitly instead of setting
it on the user's behalf: only load model files you trained yourself.
"""

import os
import pathlib
import sys
import threading
from pathlib import Path

import numpy as np
from PIL import Image

from inspector.anomaly.base import AnomalyResult

TRUST_REMOTE_CODE_ENV = "TRUST_REMOTE_CODE"


def _trust_remote_code_enabled() -> bool:
    # Same accepted values as anomalib's own check.
    return os.environ.get(TRUST_REMOTE_CODE_ENV, "0").strip().lower() in {"1", "true"}


def _support_paths_pickled_on_python_313() -> None:
    """Colab trains on Python 3.13, which pickles Path objects as `pathlib._local.PosixPath`.

    That module only exists there; elsewhere the same classes live in `pathlib`.
    """
    if sys.version_info[:2] != (3, 13):
        sys.modules.setdefault("pathlib._local", pathlib)


def _to_numpy(value) -> np.ndarray:
    """Convert a torch tensor (any device, with grad or not) or array-like to numpy."""
    if hasattr(value, "detach"):
        value = value.detach()
    if hasattr(value, "cpu"):
        value = value.cpu()
    if hasattr(value, "numpy"):
        return value.numpy()
    return np.asarray(value)


class PatchCoreDetector:
    def __init__(self, models_dir: Path):
        self.models_dir = Path(models_dir)
        self._inferencers: dict[str, object] = {}
        self._loading = threading.Lock()  # the API serves requests in threads

    def _get_inferencer(self, category: str):
        with self._loading:
            return self._load_once(category)

    def _load_once(self, category: str):
        if category not in self._inferencers:
            path = self.models_dir / category / "model.pt"
            if not path.exists():
                raise FileNotFoundError(
                    f"No trained model for category '{category}' at {path}. "
                    "Run scripts/download_models.py, or scripts/train_patchcore.py and "
                    "scripts/select_model.py."
                )
            if not _trust_remote_code_enabled():
                raise RuntimeError(
                    f"Loading {path} requires {TRUST_REMOTE_CODE_ENV}=1. anomalib's "
                    "TorchInferencer unpickles the model file, which can execute arbitrary "
                    "code. Set it only for models you trained yourself: export it in the "
                    "shell, use `uvicorn --env-file .env`, or docker compose's env_file "
                    "(Settings reads .env but does not export it)."
                )
            _support_paths_pickled_on_python_313()
            from anomalib.deploy import TorchInferencer  # lazy: heavy import

            self._inferencers[category] = TorchInferencer(path=path, device="auto")
        return self._inferencers[category]

    def preload(self, category: str) -> None:
        self._get_inferencer(category)

    def preload_all(self) -> None:
        categories = sorted(p.parent.name for p in self.models_dir.glob("*/model.pt"))
        for i, category in enumerate(categories):
            self.preload(category)
            if i == 0:  # the first prediction reads more of torch from disk
                self.predict(Image.new("RGB", (256, 256)), category)

    def predict(self, image: Image.Image, category: str) -> AnomalyResult:
        inferencer = self._get_inferencer(category)
        rgb = image.convert("RGB")
        with _inference_mode():
            # TorchInferencer accepts PIL images directly and handles dtype/scaling itself.
            prediction = inferencer.predict(image=rgb)

        amap = _to_numpy(prediction.anomaly_map).astype(np.float32).squeeze()
        # Resize the map back to the input size so bboxes line up with the original image.
        if amap.shape != (image.height, image.width):
            amap = np.asarray(
                Image.fromarray(amap).resize(image.size, Image.Resampling.BILINEAR),
                dtype=np.float32,
            )
        amap = np.clip(amap, 0.0, 1.0)
        score = float(_to_numpy(prediction.pred_score).squeeze())
        return AnomalyResult(score=score, anomaly_map=amap)


def _inference_mode():
    """`torch.inference_mode()`, or a no-op if torch isn't importable (tests with fakes)."""
    try:
        import torch
    except ImportError:
        from contextlib import nullcontext

        return nullcontext()
    return torch.inference_mode()
