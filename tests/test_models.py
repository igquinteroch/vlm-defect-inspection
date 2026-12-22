"""Choosing between coreset versions of a model (no torch, no real weights)."""

import pytest

from inspector.datasets import MODEL_FILES, variant_name
from scripts.backup_models import MANIFEST, back_up, is_backed_up, restore
from scripts.benchmark_models import summarize_ratio, to_markdown
from scripts.select_model import select_model


@pytest.fixture
def models_dir(tmp_path):
    for category in ("pcb1", "pcb2"):
        for ratio in (0.1, 0.01):
            folder = tmp_path / category / variant_name(ratio)
            folder.mkdir(parents=True)
            for name in MODEL_FILES:
                (folder / name).write_text(f"{category} {ratio}")
    return tmp_path


def test_variant_folder_names():
    assert [variant_name(r) for r in (0.1, 0.01)] == ["coreset_0.1", "coreset_0.01"]


def test_select_model_can_switch_versions(models_dir):
    for ratio in (0.1, 0.01):
        select_model(models_dir, ["pcb1", "pcb2"], ratio)
        for category in ("pcb1", "pcb2"):
            for name in MODEL_FILES:
                assert (models_dir / category / name).read_text() == f"{category} {ratio}"
    assert (models_dir / "pcb1/coreset_0.1/model.pt").is_file()


def test_select_model_changes_nothing_if_a_file_is_missing(models_dir):
    (models_dir / "pcb2/coreset_0.1/metrics.json").unlink()
    with pytest.raises(FileNotFoundError, match="pcb2"):
        select_model(models_dir, ["pcb1", "pcb2"], 0.1)
    assert not (models_dir / "pcb1/model.pt").exists()


def test_benchmark_summary_uses_the_measured_ram():
    def row(category, auroc):
        aurocs = dict.fromkeys(
            ("image_AUROC", "pixel_AUROC", "calibration_image_AUROC", "calibration_pixel_AUROC"),
            auroc,
        )
        return {
            "category": category,
            "coreset_ratio": 0.1,
            **aurocs,
            "size_mb": 600.0,
            "ram_mb": 1200.0,
            "latency_ms": 100.0,
        }

    total = summarize_ratio([row("pcb1", 0.9), row("pcb2", 1.0)], ram_mb=1900.0)
    assert total["ram_mb"] == 1900.0
    assert total["size_mb"] == 1200.0
    assert total["image_AUROC"] == pytest.approx(0.95)
    assert "| all (2) | 0.1 | 0.9500 |" in to_markdown([total])


def test_backup_round_trip(models_dir, tmp_path):
    source, backup = models_dir / "pcb1/coreset_0.1", tmp_path / "drive/pcb1"
    assert not is_backed_up(backup)
    back_up(source, backup)
    assert is_backed_up(backup)
    restore(backup, tmp_path / "restored")
    for name in MODEL_FILES:
        assert (tmp_path / "restored" / name).read_text() == (source / name).read_text()


@pytest.mark.parametrize("name", [*MODEL_FILES, MANIFEST])
@pytest.mark.parametrize("damage", ["missing", "truncated"])
def test_interrupted_backup_does_not_count(models_dir, tmp_path, name, damage):
    backup = tmp_path / "drive"
    back_up(models_dir / "pcb1/coreset_0.1", backup)
    (backup / name).unlink() if damage == "missing" else (backup / name).write_text("{")
    assert not is_backed_up(backup)
    with pytest.raises(FileNotFoundError):
        restore(backup, tmp_path / "restored")


def test_failed_training_is_not_backed_up(models_dir, tmp_path):
    (models_dir / "pcb1/coreset_0.1/model.pt").unlink()
    with pytest.raises(FileNotFoundError, match="training failed"):
        back_up(models_dir / "pcb1/coreset_0.1", tmp_path / "drive")
    assert not is_backed_up(tmp_path / "drive")
