"""Layouts, VisA labels, calibration split and the scripts that use them, on tiny fake datasets."""

import csv
import json
from collections import Counter
from types import SimpleNamespace

import numpy as np
import pytest
from PIL import Image

from evals import run_eval
from inspector.config import Settings
from inspector.datasets import (
    CALIBRATION_FILE,
    LabeledImage,
    check_visa_split,
    list_test_images,
    list_train_good,
    split_test_images,
    stratified_calibration_keys,
    write_calibration_split,
)
from scripts import make_references
from scripts.train_patchcore import rank_preserving_scores

BAD_LABELS = ["melt", "melt", "melt", "melt", "scratch", "scratch", "missing,dirt", "missing,dirt"]
BAD_LABELS += ["wrong place,dirt", "missing"]


def save(path, shade):
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (32, 32), (shade, shade, shade)).save(path)


@pytest.fixture
def visa(tmp_path):
    """VisA after anomalib's conversion: raw CSVs next to visa_pytorch/, .JPG files."""
    root = tmp_path / "visa"
    split, anno = [], []
    for i in range(16):
        part = "train" if i < 6 else "test"
        save(root / f"visa_pytorch/pcb4/{part}/good/{i:04d}.JPG", 100 + i)
        image = f"pcb4/Data/Images/Normal/{i:04d}.JPG"
        split.append(["pcb4", part, "normal", image, ""])
        anno.append([image, "normal", ""])
    for i, label in enumerate(BAD_LABELS):
        save(root / f"visa_pytorch/pcb4/test/bad/{i:03d}.JPG", i)
        image, mask = (
            f"pcb4/Data/Images/Anomaly/{i:03d}.JPG",
            f"pcb4/Data/Masks/Anomaly/{i:03d}.png",
        )
        split.append(["pcb4", "test", "anomaly", image, mask])
        anno.append([image, label, mask])
    for path, header, rows in [
        (root / "split_csv/1cls.csv", ["object", "split", "label", "image", "mask"], split),
        (root / "pcb4/image_anno.csv", ["image", "label", "mask"], anno),
    ]:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("w", newline="") as f:
            csv.writer(f).writerows([header, *rows])
    return root


@pytest.fixture
def mvtec(tmp_path):
    root = tmp_path / "mvtec"
    for i in range(4):
        save(root / f"screw/train/good/{i:03d}.png", 100 + i)
        save(root / f"screw/test/good/{i:03d}.png", 150 + i)
        save(root / f"screw/test/scratch_head/{i:03d}.png", i)
        save(root / f"screw/test/thread_side/{i:03d}.png", 10 + i)
    return root


def test_visa_types_come_from_the_csv(visa):
    images = {i.key: i for i in list_test_images(visa, "pcb4")}
    assert len(images) == 20
    assert images["test/bad/000.JPG"].defect_types == ("melt",)
    assert images["test/bad/008.JPG"].defect_types == ("wrong place", "dirt")
    assert not images["test/good/0006.JPG"].is_defect


def test_visa_image_without_label_is_an_error(visa):
    save(visa / "visa_pytorch/pcb4/test/bad/999.JPG", 0)
    with pytest.raises(ValueError, match="999.JPG"):
        list_test_images(visa, "pcb4")


def test_mvtec_types_come_from_folders(mvtec):
    images = {i.key: i for i in list_test_images(mvtec, "screw", "mvtec")}
    assert images["test/scratch_head/000.png"].defect_types == ("scratch_head",)
    assert not images["test/good/000.png"].is_defect


def test_incomplete_conversion_is_detected(visa):
    check_visa_split(visa, "pcb4")
    (visa / "visa_pytorch/pcb4/train/good/0000.JPG").unlink()
    with pytest.raises(RuntimeError, match="1 missing"):
        check_visa_split(visa, "pcb4")


def test_calibration_is_stratified_by_type_and_deterministic(tmp_path):
    # Same shape as pcb4: common types, multi-label images and combinations that appear once.
    labels = [("missing",)] * 20 + [("extra", "dirt")] * 10 + [("scratch", "dirt")] * 10
    labels += [("burnt", "extra"), ("scratch", "missing", "dirt")]
    images = [LabeledImage(tmp_path / f"{i}", f"test/bad/{i:03d}", t) for i, t in enumerate(labels)]
    images += [LabeledImage(tmp_path / f"g{i}", f"test/good/{i:03d}", ()) for i in range(50)]

    keys = stratified_calibration_keys(images, ratio=0.3, seed=1)
    assert keys == stratified_calibration_keys(images[::-1], ratio=0.3, seed=1)
    assert keys != stratified_calibration_keys(images, ratio=0.3, seed=2)

    picked = [i for i in images if i.key in set(keys)]
    assert sum(not i.is_defect for i in picked) == 15
    assert sum(i.is_defect for i in picked) == round(0.3 * len(labels))
    total = Counter(t for types in labels for t in types)
    got = Counter(t for i in picked for t in i.defect_types)
    for defect_type, n in total.items():
        assert abs(got[defect_type] - 0.3 * n) <= 1.5, defect_type


@pytest.mark.parametrize("name", ["visa", "mvtec"])
def test_saved_split_partitions_the_test_set(name, request, tmp_path):
    category = {"visa": "pcb4", "mvtec": "screw"}[name]
    images = list_test_images(request.getfixturevalue(name), category, name)
    path = tmp_path / "models" / category / CALIBRATION_FILE
    write_calibration_split(path, images, dataset=name, category=category)

    calibration, evaluation = split_test_images(images, tmp_path / "models", category, name)
    assert calibration and evaluation
    assert sorted(calibration + evaluation, key=lambda i: i.key) == sorted(
        images, key=lambda i: i.key
    )
    assert not {i.key for i in calibration} & {i.key for i in evaluation}


def test_missing_or_mismatched_split_is_an_error(visa, tmp_path):
    images = list_test_images(visa, "pcb4")
    with pytest.raises(FileNotFoundError, match=CALIBRATION_FILE):
        split_test_images(images, tmp_path, "pcb4")

    path = tmp_path / "pcb4" / CALIBRATION_FILE
    write_calibration_split(path, images, dataset="visa", category="pcb4")
    with pytest.raises(ValueError, match="unknown files"):
        split_test_images(images[:3], tmp_path, "pcb4")
    with pytest.raises(ValueError, match="not mvtec/pcb4"):
        split_test_images(images, tmp_path, "pcb4", "mvtec")


def make_refs(visa, out):
    make_references.main(["--data", str(visa), "--categories", "pcb4", "--out", str(out)])


def test_references_come_only_from_train_good(visa, tmp_path):
    make_refs(visa, tmp_path / "refs")
    refs = {p.name for p in (tmp_path / "refs/pcb4").iterdir()}
    assert len(refs) == 2
    assert refs <= {p.name for p in list_train_good(visa, "pcb4")}
    run_eval.check_references(tmp_path / "refs", visa, "pcb4", "visa")


def test_eval_rejects_references_outside_train(visa, tmp_path):
    with pytest.raises(FileNotFoundError, match="make_references"):
        run_eval.check_references(tmp_path / "refs", visa, "pcb4", "visa")
    save(tmp_path / "refs/pcb4/0006.JPG", 106)  # a test/good image
    with pytest.raises(ValueError, match="train/good"):
        run_eval.check_references(tmp_path / "refs", visa, "pcb4", "visa")


@pytest.mark.parametrize("split", ["evaluation", "calibration"])
def test_run_eval_uses_only_the_requested_split(visa, tmp_path, monkeypatch, split):
    settings = Settings(
        _env_file=None,
        anomaly_backend="mock",
        vlm_backend="mock",
        models_dir=tmp_path / "models",
        reference_images_dir=tmp_path / "refs",
    )
    monkeypatch.setattr(run_eval, "get_settings", lambda: settings)
    make_refs(visa, tmp_path / "refs")
    held_out = write_calibration_split(
        tmp_path / "models/pcb4" / CALIBRATION_FILE,
        list_test_images(visa, "pcb4"),
        dataset="visa",
        category="pcb4",
    )

    out = str(tmp_path / "results")
    run_eval.main(["--data", str(visa), "--categories", "pcb4", "--out", out, "--split", split])

    (run_dir,) = (tmp_path / "results").iterdir()
    rows = [json.loads(line) for line in (run_dir / "predictions.jsonl").read_text().splitlines()]
    by_mode = {}
    for r in rows:
        key = r["file"].split("visa_pytorch/pcb4/")[1]
        by_mode.setdefault(r["mode"], set()).add(key)
    assert set(by_mode) == {"patchcore_only", "vlm_only", "vlm_fewshot", "hybrid"}
    for keys in by_mode.values():
        if split == "calibration":
            assert keys == set(held_out)
        else:
            assert len(keys) == 20 - len(held_out)
            assert not keys & set(held_out)
    assert ("do not report" in (run_dir / "summary.md").read_text()) == (split == "calibration")


def test_auroc_scores_keep_their_order_and_are_restored():
    class PostProcessor:
        image_threshold = 35.0
        pixel_threshold = 30.0

        def normalize_batch(self, batch):
            raise AssertionError("anomalib's clipping normalization must not run")

    pp = PostProcessor()
    raw = np.array([10.0, 34.0, 35.0, 60.0, 90.0])  # typical PatchCore distances
    batch = SimpleNamespace(pred_score=raw, anomaly_map=raw)
    with rank_preserving_scores(pp):
        pp.normalize_batch(batch)
    assert (np.diff(batch.pred_score) > 0).all()
    assert batch.pred_score.min() >= 0 and batch.pred_score.max() < 1
    assert batch.pred_score[2] == 0.5
    assert "normalize_batch" not in vars(pp)
