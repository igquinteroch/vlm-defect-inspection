"""Downloading published models (fake Hub client: no network, no real weights)."""

import json
import sys
from types import SimpleNamespace

import pytest

from inspector.datasets import MODEL_FILES
from scripts.download_models import main

REPO = "someone/patchcore-visa-pcb"


@pytest.fixture
def hub(tmp_path, monkeypatch):
    """A published repo as a local folder, plus the arguments of each download call."""
    snapshot = tmp_path / "snapshot"
    for category in ("pcb1", "pcb2"):
        (snapshot / category).mkdir(parents=True)
        for name in MODEL_FILES:
            (snapshot / category / name).write_text(f"new {category}")
        metrics = {"coreset_ratio": 0.01, "seed": 42, "calibration_image_AUROC": 0.9}
        (snapshot / category / "metrics.json").write_text(json.dumps(metrics))
    calls = []

    def snapshot_download(repo_id, **kwargs):
        calls.append({"repo_id": repo_id, **kwargs})
        return str(snapshot)

    fake = SimpleNamespace(snapshot_download=snapshot_download)
    monkeypatch.setitem(sys.modules, "huggingface_hub", fake)
    return SimpleNamespace(snapshot=snapshot, calls=calls)


def run(models_dir):
    main(["--repo-id", REPO, "--categories", "pcb1", "pcb2", "--models-dir", str(models_dir)])


def test_models_land_where_the_app_loads_them(hub, tmp_path):
    run(tmp_path / "models")
    for category in ("pcb1", "pcb2"):
        for name in MODEL_FILES:
            copied = tmp_path / "models" / category / name
            assert copied.read_text() == (hub.snapshot / category / name).read_text()
    (call,) = hub.calls
    assert call["repo_id"] == REPO
    assert set(call["allow_patterns"]) == {
        f"{c}/{n}" for c in ("pcb1", "pcb2") for n in MODEL_FILES
    }


@pytest.mark.parametrize("problem", ["missing file", "mixed ratios"])
def test_a_bad_repo_leaves_local_models_untouched(hub, tmp_path, problem):
    old = tmp_path / "models/pcb1/model.pt"
    old.parent.mkdir(parents=True)
    old.write_text("old")
    if problem == "missing file":
        (hub.snapshot / "pcb2/calibration_split.json").unlink()
        error, match = FileNotFoundError, "pcb2/calibration_split.json"
    else:
        (hub.snapshot / "pcb2/metrics.json").write_text('{"coreset_ratio": 0.1}')
        error, match = ValueError, "different coreset ratios"
    with pytest.raises(error, match=match):
        run(tmp_path / "models")
    assert old.read_text() == "old"
    assert not (tmp_path / "models/pcb2").exists()
