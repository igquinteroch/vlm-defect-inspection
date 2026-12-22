"""Fit a PatchCore model per category and export it for inference.

Usage (Colab/Kaggle GPU recommended):
    pip install -e ".[anomaly]"
    python scripts/train_patchcore.py --data data/mvtec_ad --categories screw carpet

Writes, per category:
    models/<category>/model.pt      TorchInferencer-loadable export
    models/<category>/metrics.json  {"image_AUROC": ..., "pixel_AUROC": ...} on the test split

Checked against anomalib 2.7.0. Loading the exported model later requires TRUST_REMOTE_CODE=1
(see src/inspector/anomaly/patchcore.py).
"""

import argparse
import json
import shutil
import tempfile
from pathlib import Path

METRIC_KEYS = ("image_AUROC", "pixel_AUROC")


def train_category(
    data_dir: Path,
    category: str,
    models_dir: Path,
    num_workers: int = 2,
    batch_size: int = 32,
) -> dict[str, float]:
    from anomalib.data import MVTecAD
    from anomalib.deploy import ExportType
    from anomalib.engine import Engine
    from anomalib.models import Patchcore

    datamodule = MVTecAD(
        root=data_dir,
        category=category,
        train_batch_size=batch_size,
        eval_batch_size=batch_size,
        num_workers=num_workers,
    )
    model = Patchcore()  # defaults: wide_resnet50_2 backbone, layer2+layer3 features

    with tempfile.TemporaryDirectory(prefix=f"patchcore_{category}_") as tmp:
        # Keep Lightning logs/checkpoints out of the repo; only model.pt survives.
        engine = Engine(default_root_dir=tmp)
        engine.fit(model=model, datamodule=datamodule)
        results = engine.test(model=model, datamodule=datamodule)

        # anomalib 2.7 writes to <export_root>/weights/torch/model.pt.
        exported = engine.export(
            model=model, export_type=ExportType.TORCH, export_root=Path(tmp) / "export"
        )
        if exported is None or not Path(exported).exists():
            raise RuntimeError(f"[{category}] export failed: no model file produced")

        out_dir = models_dir / category
        out_dir.mkdir(parents=True, exist_ok=True)
        shutil.move(str(exported), out_dir / "model.pt")

    metrics = _extract_metrics(results)
    (out_dir / "metrics.json").write_text(json.dumps(metrics, indent=2) + "\n")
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


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--categories", nargs="+", required=True)
    parser.add_argument("--models-dir", type=Path, default=Path("models"))
    parser.add_argument("--num-workers", type=int, default=2)
    parser.add_argument("--batch-size", type=int, default=32)
    args = parser.parse_args()

    all_metrics = {}
    for category in args.categories:
        all_metrics[category] = train_category(
            args.data,
            category,
            args.models_dir,
            num_workers=args.num_workers,
            batch_size=args.batch_size,
        )
    print(json.dumps(all_metrics, indent=2))


if __name__ == "__main__":
    main()
