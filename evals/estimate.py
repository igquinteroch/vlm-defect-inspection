"""Estimate calls and cost of the evaluation from a finished calibration run. Makes no calls.

Usage:
    python -m evals.estimate results/<calibration run>
"""

import argparse
import json
from pathlib import Path

from evals.records import load_records
from inspector.datasets import DEFAULT_ROOTS, list_test_images, split_test_images
from inspector.schemas import Mode


def estimate(records: list[dict], boards: dict[str, int]) -> list[dict]:
    """Per mode: expected calls and cost, and the maximum if the VLM saw every board."""
    rows = []
    for mode in dict.fromkeys(r["mode"] for r in records):
        row = {"mode": mode, "calls": 0.0, "cost": 0.0, "max_calls": 0, "max_cost": 0.0}
        for category, n in boards.items():
            group = [r for r in records if (r["mode"], r["category"]) == (mode, category)]
            called = [r for r in group if r["vlm_called"]]
            if not called:
                continue
            per_call = sum(r["cost_usd"] for r in called) / len(called)
            calls = n * len(called) / len(group)
            row["calls"] += calls
            row["cost"] += calls * per_call
            row["max_calls"] += n
            row["max_cost"] += n * per_call
        rows.append(row)
    return rows


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("run", type=Path)
    parser.add_argument("--models-dir", type=Path, default=Path("models"))
    args = parser.parse_args(argv)
    config = json.loads((args.run / "run.json").read_text())
    if config["flagged_only"] and Mode.HYBRID in config["modes"]:
        print("Warning: this run only has flagged boards, so the hybrid call rate is too high.")
    dataset = config["dataset"]
    boards = {}
    for c in config["categories"]:
        images = list_test_images(DEFAULT_ROOTS[dataset], c, dataset)
        boards[c] = len(split_test_images(images, args.models_dir, c, dataset)[1])
    print(f"Evaluation boards: {boards} | {config['vlm_model']}")
    rows = estimate(load_records(args.run), boards)
    total = {k: sum(r[k] for r in rows) for k in ("calls", "cost", "max_calls", "max_cost")}
    print("| Mode | Expected calls | Expected cost | Max calls | Max cost |\n|---|---|---|---|---|")
    for r in [*rows, {"mode": "total", **total}]:
        print(
            f"| {r['mode']} | {r['calls']:.0f} | ${r['cost']:.2f} "
            f"| {r['max_calls']} | ${r['max_cost']:.2f} |"
        )


if __name__ == "__main__":
    main()
