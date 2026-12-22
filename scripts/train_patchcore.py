"""Fit a PatchCore model per category and export it for inference.

Usage (Colab GPU recommended):
    pip install -e ".[anomaly]"
    python scripts/train_patchcore.py                  # VisA pcb1-pcb4, downloads if missing
    python scripts/train_patchcore.py --dataset mvtec --data data/mvtec_ad --categories screw

Writes to models/<category>/coreset_<ratio>/:
    model.pt                TorchInferencer-loadable export
    metrics.json            image/pixel AUROC on the full test split and on the calibration images,
                            plus the coreset ratio and training seed
    calibration_split.json  test images reserved for calibration (the same for every ratio)

--coreset-ratio is the share of training patches kept in the memory bank: lower means a smaller and
faster model, possibly less accurate. The app and the evals load models/<category>/ directly; copy
the version you want there with scripts/select_model.py.

By default anomalib picks the decision threshold on the same images it is tested on. Here the
threshold and score normalization see only the calibration images, which the evals then exclude.
See docs/decisions.md #10.

Checked against anomalib 2.7.0. Loading the exported model later requires TRUST_REMOTE_CODE=1
(see src/inspector/anomaly/patchcore.py).
"""

import argparse
import json
import logging
import os
import shutil
import tempfile
from contextlib import contextmanager
from pathlib import Path

from inspector.datasets import (
    CALIBRATION_FILE,
    CALIBRATION_RATIO,
    CALIBRATION_SEED,
    MODEL_FILES,
    add_dataset_args,
    category_dir,
    check_visa_split,
    list_test_images,
    resolve_dataset_args,
    variant_name,
    write_calibration_split,
)

METRIC_KEYS = ("image_AUROC", "pixel_AUROC")
DEFAULT_CORESET_RATIO = 0.1  # anomalib's default
TRAINING_SEED = 42


def disable_progress_bars() -> None:
    """Call before anomalib is imported: tqdm reads its setting at import time.

    Coreset selection alone updates a tqdm bar for tens of thousands of steps, enough output to
    freeze a notebook. The Trainer's own flags do not reach it.
    """
    os.environ.setdefault("TQDM_DISABLE", "1")
    os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")


def make_repeatable(seed: int) -> None:
    """Seed every random generator and avoid the cheap sources of GPU nondeterminism.

    Coreset selection is random (projection matrix and starting point), so unseeded runs differ.
    `torch.use_deterministic_algorithms` is left off because it can slow training down; tiny
    differences between GPU types or library versions are still possible.
    """
    import torch
    from lightning.pytorch import seed_everything

    seed_everything(seed, workers=True, verbose=False)
    torch.backends.cudnn.deterministic = True
    torch.backends.cudnn.benchmark = False


def build_datamodule(dataset: str, data_dir: Path, category: str, **kwargs):
    """anomalib datamodule whose validation set is exactly `calibration_keys`.

    Set `calibration_keys` before setup(). The test set stays complete.
    """
    from anomalib.data import MVTecAD, Visa

    base = Visa if dataset == "visa" else MVTecAD
    root = category_dir(data_dir, category, dataset).resolve()

    class CalibratedDataModule(base):
        calibration_keys: frozenset[str] = frozenset()

        def _create_val_split(self) -> None:
            keys = [
                Path(p).resolve().relative_to(root).as_posix()
                for p in self.test_data.samples.image_path
            ]
            indices = [i for i, key in enumerate(keys) if key in self.calibration_keys]
            if not indices or len(indices) != len(self.calibration_keys):
                raise RuntimeError(
                    f"[{category}] matched {len(indices)} of {len(self.calibration_keys)} "
                    "calibration images"
                )
            self.val_data = self.test_data.subsample(indices)

    return CalibratedDataModule(root=data_dir, category=category, **kwargs)


@contextmanager
def rank_preserving_scores(post_processor):
    """Make AUROC independent of the calibrated threshold while testing.

    anomalib's normalization clips scores to [0, 1], and the ties that creates change AUROC.
    Raw scores do not work either: torchmetrics applies a sigmoid to values outside [0, 1], which
    turns PatchCore distances into a constant 1.0 (AUROC of exactly 0.5). x / (x + threshold) is
    strictly increasing for distances (x >= 0), stays below 1 and still maps the threshold to 0.5.
    """

    def squash(batch) -> None:
        pp = post_processor
        batch.pred_score = batch.pred_score / (batch.pred_score + pp.image_threshold)
        batch.anomaly_map = batch.anomaly_map / (batch.anomaly_map + pp.pixel_threshold)

    post_processor.normalize_batch = squash  # shadows the method on this instance only
    try:
        yield
    finally:
        del post_processor.normalize_batch


def train_category(
    data_dir: Path,
    category: str,
    models_dir: Path,
    dataset: str = "visa",
    num_workers: int = 2,
    batch_size: int = 32,
    calibration_ratio: float = CALIBRATION_RATIO,
    calibration_seed: int = CALIBRATION_SEED,
    coreset_ratio: float = DEFAULT_CORESET_RATIO,
    seed: int = TRAINING_SEED,
) -> dict[str, float]:
    if not 0 < coreset_ratio <= 1:
        raise ValueError(f"coreset_ratio must be in (0, 1], got {coreset_ratio}")

    from anomalib.deploy import ExportType
    from anomalib.engine import Engine
    from anomalib.models import Patchcore
    from lightning_utilities.core import rank_zero

    # Lightning's info messages. Its logger's name depends on which of its packages loaded last.
    rank_zero.log.setLevel(logging.WARNING)

    make_repeatable(seed)  # per model, so results do not depend on which ones ran before

    datamodule = build_datamodule(
        dataset,
        data_dir,
        category,
        train_batch_size=batch_size,
        eval_batch_size=batch_size,
        num_workers=num_workers,
    )
    datamodule.prepare_data()  # downloads and converts if needed; the split needs the files
    if dataset == "visa":
        check_visa_split(data_dir, category)

    # Other defaults: wide_resnet50_2 backbone, layer2+layer3 features.
    model = Patchcore(coreset_sampling_ratio=coreset_ratio)

    with tempfile.TemporaryDirectory(prefix=f"patchcore_{category}_") as tmp:
        # Keep Lightning logs/checkpoints out of the repo; only the final files survive.
        split_path = Path(tmp) / CALIBRATION_FILE
        datamodule.calibration_keys = frozenset(
            write_calibration_split(
                split_path,
                list_test_images(data_dir, category, dataset),
                dataset=dataset,
                category=category,
                ratio=calibration_ratio,
                seed=calibration_seed,
            )
        )

        engine = Engine(default_root_dir=tmp, enable_progress_bar=False, enable_model_summary=False)
        engine.fit(model=model, datamodule=datamodule)

        with rank_preserving_scores(model.post_processor):
            full_test = engine.test(model=model, datamodule=datamodule, verbose=False)
            # Choosing a coreset ratio is tuning, so it needs a score without evaluation images.
            datamodule.test_data = datamodule.val_data
            calibration = engine.test(model=model, datamodule=datamodule, verbose=False)

        # For ONNX's sake, anomalib exports a resize without antialiasing, unlike the one used to
        # fit and calibrate. On large photos that shifts the scores and most good boards get
        # flagged. We export to torch, so ship the training transform. See decisions.md #11.
        model.pre_processor.export_transform = model.pre_processor.transform

        # anomalib 2.7 writes to <export_root>/weights/torch/model.pt.
        exported = engine.export(
            model=model, export_type=ExportType.TORCH, export_root=Path(tmp) / "export"
        )
        if exported is None or not Path(exported).exists():
            raise RuntimeError(f"[{category}] export failed: no model file produced")
        metrics = {
            "coreset_ratio": coreset_ratio,
            "seed": seed,
            **_extract_metrics(full_test),
            **{f"calibration_{k}": v for k, v in _extract_metrics(calibration).items()},
        }

        # Written together at the end, so a failed run never pairs a new split with an old model.
        out_dir = models_dir / category / variant_name(coreset_ratio)
        out_dir.mkdir(parents=True, exist_ok=True)
        metrics_path = Path(tmp) / "metrics.json"
        metrics_path.write_text(json.dumps(metrics, indent=2) + "\n")
        for name, source in zip(MODEL_FILES, (exported, metrics_path, split_path), strict=True):
            shutil.move(str(source), out_dir / name)

    print(f"[{category}] saved {out_dir / 'model.pt'} | {metrics}")
    return metrics


def _extract_metrics(results: list[dict]) -> dict[str, float]:
    merged: dict[str, float] = {}
    for entry in results or []:
        merged.update(entry)
    missing = [k for k in METRIC_KEYS if k not in merged]
    if missing:
        raise RuntimeError(f"engine.test() did not report {missing}; got {sorted(merged)}")
    return {k: float(merged[k]) for k in METRIC_KEYS}


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser()
    add_dataset_args(parser)
    parser.add_argument("--models-dir", type=Path, default=Path("models"))
    parser.add_argument("--num-workers", type=int, default=2)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--coreset-ratio", type=float, default=DEFAULT_CORESET_RATIO)
    parser.add_argument("--seed", type=int, default=TRAINING_SEED, help="training seed")
    parser.add_argument("--calibration-ratio", type=float, default=CALIBRATION_RATIO)
    parser.add_argument("--calibration-seed", type=int, default=CALIBRATION_SEED)
    args = parser.parse_args(argv)
    resolve_dataset_args(parser, args)
    disable_progress_bars()

    all_metrics = {}
    for category in args.categories:
        all_metrics[category] = train_category(
            args.data,
            category,
            args.models_dir,
            dataset=args.dataset,
            num_workers=args.num_workers,
            batch_size=args.batch_size,
            calibration_ratio=args.calibration_ratio,
            calibration_seed=args.calibration_seed,
            coreset_ratio=args.coreset_ratio,
            seed=args.seed,
        )
    print(json.dumps(all_metrics, indent=2))


if __name__ == "__main__":
    main()
