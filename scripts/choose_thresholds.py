"""Choose each product line's anomaly threshold on its calibration images (docs/decisions.md #14).

Rule: the highest threshold that flags at least 98% of the defective calibration boards. Also stores
higher thresholds (lower recall targets) for the sensitivity analysis. Runs PatchCore only: no VLM.

Usage:
    TRUST_REMOTE_CODE=1 python scripts/choose_thresholds.py

Writes src/inspector/thresholds.json, which the app and the evals load.
"""

import argparse
import json
import math
from pathlib import Path

from PIL import Image

from inspector.anomaly.patchcore import PatchCoreDetector
from inspector.datasets import (
    add_dataset_args,
    list_test_images,
    resolve_dataset_args,
    split_test_images,
)
from inspector.thresholds import THRESHOLDS_FILE

TARGET_RECALL = 0.98
SENSITIVITY_RECALLS = (0.95, 0.90, 0.80)
ANOMALIB_THRESHOLD = 0.5  # its best-F1 threshold, after normalization


def highest_threshold(defect_scores: list[float], target_recall: float) -> float:
    """Highest threshold (rounded down to 3 decimals) with `score >= threshold` recall >= target.

    Rounding down keeps the board that defines it above the threshold when another device gives a
    slightly different score.
    """
    allowed_misses = math.floor(len(defect_scores) * (1 - target_recall) + 1e-9)
    return math.floor(sorted(defect_scores)[allowed_misses] * 1000) / 1000


def choose(defect_scores: list[float], good_scores: list[float]) -> dict:
    def rate(scores: list[float], threshold: float) -> float:
        return round(sum(s >= threshold for s in scores) / len(scores), 4)

    main = highest_threshold(defect_scores, TARGET_RECALL)
    others = {f"recall_{r:.0%}": highest_threshold(defect_scores, r) for r in SENSITIVITY_RECALLS}
    others["anomalib"] = max(main, ANOMALIB_THRESHOLD)  # never below: those replies do not exist
    return {
        "threshold": main,
        "calibration_recall": rate(defect_scores, main),
        "calibration_false_alarm_rate": rate(good_scores, main),
        "calibration_defects": len(defect_scores),
        "sensitivity": others,
    }


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser()
    add_dataset_args(parser)
    parser.add_argument("--models-dir", type=Path, default=Path("models"))
    parser.add_argument("--out", type=Path, default=THRESHOLDS_FILE)
    args = parser.parse_args(argv)
    resolve_dataset_args(parser, args)

    detector = PatchCoreDetector(args.models_dir)
    categories = {}
    for category in args.categories:
        images = list_test_images(args.data, category, args.dataset)
        calibration, _ = split_test_images(images, args.models_dir, category, args.dataset)
        scores = {True: [], False: []}
        for item in calibration:
            score = detector.predict(Image.open(item.path).convert("RGB"), category).score
            scores[item.is_defect].append(score)
        metrics = json.loads((args.models_dir / category / "metrics.json").read_text())
        categories[category] = {
            "coreset_ratio": metrics["coreset_ratio"],
            "seed": metrics["seed"],
            **choose(scores[True], scores[False]),
        }
        print(category, categories[category])
    result = {"rule": f"highest with calibration recall >= {TARGET_RECALL}"}
    args.out.write_text(json.dumps({**result, "categories": categories}, indent=2) + "\n")


if __name__ == "__main__":
    main()
