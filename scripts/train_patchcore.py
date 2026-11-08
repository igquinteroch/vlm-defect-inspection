"""Fit a PatchCore model per category and export it for inference.

Usage (Colab/Kaggle GPU recommended):
    pip install -e ".[anomaly]"
    python scripts/train_patchcore.py --data data/mvtec_ad --categories screw carpet

Exports models/<category>/model.pt and prints image/pixel AUROC on the test split.

NOTE: written against anomalib 2.x. Class and argument names have changed across versions,
so check `pip show anomalib` and the anomalib docs if an import fails.
"""

import argparse
import shutil
from pathlib import Path


def train_category(data_dir: Path, category: str, models_dir: Path) -> None:
    from anomalib.data import MVTecAD
    from anomalib.deploy import ExportType
    from anomalib.engine import Engine
    from anomalib.models import Patchcore

    datamodule = MVTecAD(root=data_dir, category=category)
    model = Patchcore()  # defaults: wide_resnet50_2 backbone, layer2+layer3 features
    engine = Engine()

    engine.fit(model=model, datamodule=datamodule)
    engine.test(model=model, datamodule=datamodule)  # logs image_AUROC / pixel_AUROC

    out_dir = models_dir / category
    out_dir.mkdir(parents=True, exist_ok=True)
    exported = engine.export(model=model, export_type=ExportType.TORCH, export_root=out_dir)
    if exported and Path(exported) != out_dir / "model.pt":
        shutil.move(str(exported), out_dir / "model.pt")
    print(f"[{category}] saved to {out_dir / 'model.pt'}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--categories", nargs="+", required=True)
    parser.add_argument("--models-dir", type=Path, default=Path("models"))
    args = parser.parse_args()
    for category in args.categories:
        train_category(args.data, category, args.models_dir)


if __name__ == "__main__":
    main()
