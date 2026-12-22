"""Run every inspection mode over a dataset's test split and write a comparison table.

Usage:
    python -m evals.run_eval --limit 50                      # VisA pcb1-pcb4 from data/visa
    python -m evals.run_eval --split calibration             # while iterating on prompts/thresholds
    python -m evals.run_eval --dataset mvtec --data data/mvtec_ad --categories screw

Images listed in models/<category>/calibration_split.json are excluded in every mode, because the
detector's threshold was tuned on them. Tune anything (prompts included) with
`--split calibration` only; the default `evaluation` split is for reported numbers.

Writes per-sample predictions to results/<run>/predictions.jsonl and a summary table
to results/<run>/summary.md, ready to paste into the README.
"""

import argparse
import filecmp
import json
import random
from datetime import datetime
from pathlib import Path

from PIL import Image

from evals.metrics import Sample, summarize
from inspector.anomaly import build_detector
from inspector.config import get_settings
from inspector.datasets import (
    IMAGE_EXTENSIONS,
    LabeledImage,
    add_dataset_args,
    list_test_images,
    list_train_good,
    resolve_dataset_args,
    split_test_images,
)
from inspector.pipeline import InspectionPipeline
from inspector.schemas import Mode
from inspector.vlm import build_vlm


def select_images(
    data_dir: Path,
    category: str,
    models_dir: Path,
    dataset: str = "visa",
    split: str = "evaluation",
    limit: int | None = None,
    seed: int = 42,
) -> list[LabeledImage]:
    images = list_test_images(data_dir, category, dataset)
    calibration, evaluation = split_test_images(images, models_dir, category, dataset)
    items = calibration if split == "calibration" else evaluation
    random.Random(seed).shuffle(items)  # fixed seed so every mode sees the same subset
    return items[:limit] if limit else items


def check_references(references_dir: Path, data_dir: Path, category: str, dataset: str) -> None:
    """Few-shot references must exist and be copies of train/good images."""
    folder = Path(references_dir) / category
    refs = (
        [p for p in folder.iterdir() if p.suffix.lower() in IMAGE_EXTENSIONS]
        if folder.is_dir()
        else []
    )
    if not refs:
        raise FileNotFoundError(f"No references in {folder}. Run scripts/make_references.py first.")
    train = {p.name: p for p in list_train_good(data_dir, category, dataset)}
    for ref in refs:
        if ref.name not in train or not filecmp.cmp(ref, train[ref.name], shallow=False):
            raise ValueError(f"{ref} is not a {category} train/good image")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser()
    add_dataset_args(parser)
    parser.add_argument("--modes", nargs="+", default=[m.value for m in Mode])
    parser.add_argument("--split", choices=["evaluation", "calibration"], default="evaluation")
    parser.add_argument("--limit", type=int, default=None, help="images per category")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--out", type=Path, default=Path("results"))
    args = parser.parse_args(argv)
    resolve_dataset_args(parser, args)

    settings = get_settings()

    # Check every category before the first paid VLM call.
    selected = {}
    for category in args.categories:
        selected[category] = select_images(
            args.data,
            category,
            settings.models_dir,
            args.dataset,
            args.split,
            args.limit,
            args.seed,
        )
        if Mode.VLM_FEWSHOT.value in args.modes:
            check_references(settings.reference_images_dir, args.data, category, args.dataset)

    pipeline = InspectionPipeline(build_detector(settings), build_vlm(settings), settings)
    run_dir = args.out / datetime.now().strftime("%Y%m%d-%H%M%S")
    run_dir.mkdir(parents=True, exist_ok=True)

    rows: list[tuple[str, str, dict]] = []
    with (run_dir / "predictions.jsonl").open("w") as preds:
        for category, images in selected.items():
            for mode_name in args.modes:
                mode = Mode(mode_name)
                samples = []
                for item in images:
                    report = pipeline.run(Image.open(item.path).convert("RGB"), category, mode)
                    samples.append(
                        Sample(
                            is_defect=item.is_defect,
                            true_types=item.defect_types,
                            predicted=report.verdict.value,
                            predicted_type=report.defect_type,
                            latency_ms=report.latency_ms,
                        )
                    )
                    record = {
                        "file": str(item.path),
                        "split": args.split,
                        "true_types": item.defect_types,
                        **report.model_dump(),
                    }
                    preds.write(json.dumps(record) + "\n")
                summary = summarize(samples).as_dict()
                rows.append((category, mode_name, summary))
                print(f"{category:>12} | {mode_name:<12} | {summary}")

    write_markdown(rows, run_dir / "summary.md", settings, args.split)
    print(f"\nResults in {run_dir}")


def write_markdown(rows, path: Path, settings, split: str) -> None:
    cols = [
        "n",
        "recall",
        "precision",
        "f1",
        "false_alarm_rate",
        "type_match_rate",
        "p50_latency_ms",
    ]
    lines = [
        f"VLM: `{settings.vlm_model}` ({settings.vlm_backend}), "
        f"anomaly: {settings.anomaly_backend}, split: {split}\n",
    ]
    if split == "calibration":
        lines.append("**Calibration split: for tuning only, do not report these numbers.**\n")
    lines += [
        "| Category | Mode | " + " | ".join(cols) + " |",
        "|---|---|" + "---|" * len(cols),
    ]
    for category, mode, s in rows:
        lines.append(f"| {category} | {mode} | " + " | ".join(str(s[c]) for c in cols) + " |")
    path.write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
