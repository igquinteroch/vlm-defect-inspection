import numpy as np
import pytest
from PIL import Image

from inspector.anomaly.mock import MockDetector
from inspector.config import Settings
from inspector.pipeline import InspectionPipeline
from inspector.vlm.mock import MockVLM


@pytest.fixture
def settings(tmp_path) -> Settings:
    return Settings(
        _env_file=None,
        anomaly_backend="mock",
        vlm_backend="mock",
        reference_images_dir=tmp_path / "refs",
        anomaly_threshold=0.5,
        heatmap_peak_fraction=0.9,
    )


@pytest.fixture
def pipeline(settings) -> InspectionPipeline:
    return InspectionPipeline(MockDetector(), MockVLM(), settings)


@pytest.fixture
def clean_image() -> Image.Image:
    """Uniform bright image: the mock detector should not flag it."""
    return Image.new("RGB", (128, 128), (230, 230, 230))


@pytest.fixture
def defect_image() -> Image.Image:
    """Mostly dark image with a darker square: the mock detector flags the square."""
    arr = np.full((128, 128, 3), 60, dtype=np.uint8)
    arr[40:70, 50:90] = 0
    return Image.fromarray(arr)
