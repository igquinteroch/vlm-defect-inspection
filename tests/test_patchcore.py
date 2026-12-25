"""PatchCoreDetector against a fake `anomalib.deploy` (no torch, no anomalib, no weights)."""

import pathlib
import pickle
import sys
import types
from types import SimpleNamespace

import numpy as np
import pytest
from PIL import Image

from inspector.anomaly.patchcore import PatchCoreDetector


class FakeInferencer:
    """Stands in for anomalib's TorchInferencer; returns numpy arrays like a batch of one."""

    instances: list["FakeInferencer"] = []
    map_size = (32, 32)
    map_value = 0.5
    score = 0.8

    def __init__(self, path, device="auto"):
        self.path = path
        self.device = device
        self.inputs: list = []
        FakeInferencer.instances.append(self)

    def predict(self, image):
        self.inputs.append(image)
        h, w = self.map_size
        amap = np.full((1, 1, h, w), self.map_value, dtype=np.float32)
        return SimpleNamespace(anomaly_map=amap, pred_score=np.array([self.score]))


@pytest.fixture
def fake_anomalib(monkeypatch):
    FakeInferencer.instances = []
    FakeInferencer.map_size = (32, 32)
    FakeInferencer.map_value = 0.5
    FakeInferencer.score = 0.8

    anomalib = types.ModuleType("anomalib")
    deploy = types.ModuleType("anomalib.deploy")
    deploy.TorchInferencer = FakeInferencer
    anomalib.deploy = deploy
    monkeypatch.setitem(sys.modules, "anomalib", anomalib)
    monkeypatch.setitem(sys.modules, "anomalib.deploy", deploy)
    # Make `import torch` fail even if it is installed, so these tests behave the same
    # on the light CI install and on a dev machine with the [anomaly] extra.
    monkeypatch.setitem(sys.modules, "torch", None)
    monkeypatch.setenv("TRUST_REMOTE_CODE", "1")
    return FakeInferencer


@pytest.fixture
def models_dir(tmp_path):
    for category in ("screw", "carpet"):
        (tmp_path / category).mkdir()
        (tmp_path / category / "model.pt").write_bytes(b"fake")
    return tmp_path


@pytest.fixture
def image():
    return Image.new("RGB", (120, 80), (128, 128, 128))  # width 120, height 80


def test_missing_model_raises_file_not_found(fake_anomalib, tmp_path, image):
    detector = PatchCoreDetector(tmp_path)
    with pytest.raises(FileNotFoundError, match="screw"):
        detector.predict(image, "screw")


@pytest.mark.parametrize("value", [None, "0", "false", ""])
def test_requires_trust_remote_code(fake_anomalib, models_dir, image, monkeypatch, value):
    if value is None:
        monkeypatch.delenv("TRUST_REMOTE_CODE", raising=False)
    else:
        monkeypatch.setenv("TRUST_REMOTE_CODE", value)
    detector = PatchCoreDetector(models_dir)
    with pytest.raises(RuntimeError, match="TRUST_REMOTE_CODE=1"):
        detector.predict(image, "screw")
    assert fake_anomalib.instances == []  # never constructed the inferencer


def test_anomaly_map_resized_to_image(fake_anomalib, models_dir, image):
    result = PatchCoreDetector(models_dir).predict(image, "screw")
    assert result.anomaly_map.shape == (image.height, image.width)
    assert result.anomaly_map.dtype == np.float32


def test_anomaly_map_clipped_to_unit_range(fake_anomalib, models_dir, image):
    fake_anomalib.map_value = 3.0
    high = PatchCoreDetector(models_dir).predict(image, "screw").anomaly_map
    assert high.max() == pytest.approx(1.0)

    fake_anomalib.map_value = -2.0
    low = PatchCoreDetector(models_dir).predict(image, "screw").anomaly_map
    assert low.min() == pytest.approx(0.0)


def test_score_is_python_float(fake_anomalib, models_dir, image):
    result = PatchCoreDetector(models_dir).predict(image, "screw")
    assert type(result.score) is float
    assert result.score == pytest.approx(0.8)


def test_passes_pil_image_to_inferencer(fake_anomalib, models_dir):
    rgba = Image.new("RGBA", (40, 40))
    PatchCoreDetector(models_dir).predict(rgba, "screw")
    (sent,) = fake_anomalib.instances[0].inputs
    assert isinstance(sent, Image.Image)
    assert sent.mode == "RGB"


def test_inferencer_cached_per_category(fake_anomalib, models_dir, image):
    detector = PatchCoreDetector(models_dir)
    detector.predict(image, "screw")
    detector.predict(image, "screw")
    detector.predict(image, "carpet")
    detector.predict(image, "carpet")

    assert len(fake_anomalib.instances) == 2
    paths = sorted(str(i.path) for i in fake_anomalib.instances)
    assert paths == sorted(str(models_dir / c / "model.pt") for c in ("carpet", "screw"))


def test_models_trained_on_python_313_can_be_unpickled(fake_anomalib, models_dir, image):
    PatchCoreDetector(models_dir).predict(image, "screw")
    pickled = b"cpathlib._local\nPurePosixPath\n(S'models'\ntR."
    assert pickle.loads(pickled) == pathlib.PurePosixPath("models")


def test_preload_all_loads_each_model_once(fake_anomalib, tmp_path, monkeypatch):
    monkeypatch.setenv("TRUST_REMOTE_CODE", "1")
    for category in ("pcb1", "pcb2"):
        (tmp_path / category).mkdir()
        (tmp_path / category / "model.pt").write_bytes(b"")
    (tmp_path / "pcb3").mkdir()  # no model
    detector = PatchCoreDetector(tmp_path)
    detector.preload_all()
    detector.preload_all()
    assert sorted(detector._inferencers) == ["pcb1", "pcb2"]
