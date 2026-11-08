"""Run every inspection mode over a dataset's test split and write a comparison table.

Usage:
    python -m evals.run_eval --data data/mvtec_ad --categories screw carpet \
        --modes vlm_only vlm_fewshot hybrid --limit 50

Expects the MVTec AD layout: <data>/<category>/test/<good|defect_type>/*.png
Writes per-sample predictions to results/<run>/predictions.jsonl and a summary table
to results/<run>/summary.md, ready to paste into the README.
"""

import argparse
import json
import random
from datetime import datetime
from pathlib import Path

from PIL import Image

from evals.metrics import Sample, summarize
from inspector.anomaly import build_detector
from inspector.config import get_settings
from inspector.pipeline import IMAGE_EXTENSIONS, InspectionPipeline
from inspector.schemas import Mode
from inspector.vlm import build_vlm


def iter_test_images(data_dir: Path, category: str, limit: int | None, seed: int):
    test_dir = data_dir / category / "test"
    if not test_dir.is_dir():
        raise FileNotFoundError(f"Missing {test_dir}")
    items = [
        (path, sub.name)
        for sub in sorted(test_dir.iterdir())
        if sub.is_dir()
        for path in sorted(sub.iterdir())
        if path.suffix.lower() in IMAGE_EXTENSIONS
    ]
    random.Random(seed).shuffle(items)  # fixed seed so every mode sees the same subset
    return items[:limit] if limit else items


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--categories", nargs="+", required=True)
    parser.add_argument("--modes", nargs="+", default=[m.value for m in Mode])
    parser.add_argument("--limit", type=int, default=None, help="images per category")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--out", type=Path, default=Path("results"))
    args = parser.parse_args()

    settings = get_settings()
    pipeline = InspectionPipeline(build_detector(settings), build_vlm(settings), settings)
    run_dir = args.out / datetime.now().strftime("%Y%m%d-%H%M%S")
    run_dir.mkdir(parents=True, exist_ok=True)

    rows: list[tuple[str, str, dict]] = []
    with (run_dir / "predictions.jsonl").open("w") as preds:
        for category in args.categories:
            images = iter_test_images(args.data, category, args.limit, args.seed)
            for mode_name in args.modes:
                mode = Mode(mode_name)
                samples = []
                for path, label in images:
                    report = pipeline.run(Image.open(path).convert("RGB"), category, mode)
                    is_defect = label != "good"
                    samples.append(
                        Sample(
                            is_defect=is_defect,
                            true_type=label if is_defect else None,
                            predicted=report.verdict.value,
                            predicted_type=report.defect_type,
                            latency_ms=report.latency_ms,
                        )
                    )
                    preds.write(
                        json.dumps({"file": str(path), "label": label, **report.model_dump()})
                        + "\n"
                    )
                summary = summarize(samples).as_dict()
                rows.append((category, mode_name, summary))
                print(f"{category:>12} | {mode_name:<12} | {summary}")

    write_markdown(rows, run_dir / "summary.md", settings)
    print(f"\nResults in {run_dir}")


def write_markdown(rows, path: Path, settings) -> None:
    cols = ["recall", "precision", "f1", "false_alarm_rate", "type_match_rate", "p50_latency_ms"]
    lines = [
        f"VLM: `{settings.vlm_model}` ({settings.vlm_backend}), "
        f"anomaly: {settings.anomaly_backend}\n",
        "| Category | Mode | " + " | ".join(cols) + " |",
        "|---|---|" + "---|" * len(cols),
    ]
    for category, mode, s in rows:
        lines.append(f"| {category} | {mode} | " + " | ".join(str(s[c]) for c in cols) + " |")
    path.write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
