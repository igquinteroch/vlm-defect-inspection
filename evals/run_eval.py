"""Run the inspection modes over a dataset's test split and write a comparison table.

Usage (real backends need .env values in the environment: set -a; source .env; set +a):
    python -m evals.run_eval --split calibration --per-class 5 --max-cost-usd 2   # while iterating
    python -m evals.run_eval --max-cost-usd 30                                    # reported numbers
    python -m evals.run_eval --resume results/<run> --max-cost-usd 30             # after a stop

Images listed in models/<category>/calibration_split.json are excluded in every mode, because the
detector's threshold was tuned on them. Tune anything (prompts included) with
`--split calibration` only; the default `evaluation` split is for reported numbers.

Every reply is saved as it arrives, so --resume never pays for the same call twice. It refuses to
continue a run whose settings, prompts or thresholds have changed.

Writes to results/<run>/: run.json (settings), predictions.jsonl, summary.md and summary.json.
"""

import argparse
import filecmp
import hashlib
import json
import random
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

from PIL import Image

import inspector.catalog
import inspector.vlm.prompts
from evals.records import ALL, at_thresholds, load_records, record_id, summaries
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
from inspector.thresholds import THRESHOLDS_FILE, load_thresholds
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


def take_per_class(items: list[LabeledImage], n: int) -> list[LabeledImage]:
    good = [i for i in items if not i.is_defect][:n]
    return good + [i for i in items if i.is_defect][:n]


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


def calibrated_thresholds(categories: list[str], models_dir: Path) -> dict[str, dict]:
    """Entries of thresholds.json, checked against the models they were measured on."""
    entries = json.loads(THRESHOLDS_FILE.read_text())["categories"]
    for category in categories:
        if category not in entries:
            raise ValueError(f"No threshold for {category}. Run scripts/choose_thresholds.py.")
        metrics = json.loads((models_dir / category / "metrics.json").read_text())
        for key in ("coreset_ratio", "seed"):
            if metrics[key] != entries[category][key]:
                raise ValueError(
                    f"{category}: thresholds.json was made with {key}={entries[category][key]}, "
                    f"but the model has {metrics[key]}. Run scripts/choose_thresholds.py."
                )
    return {c: entries[c] for c in categories}


def _prompt_hash() -> str:
    files = (inspector.vlm.prompts.__file__, inspector.catalog.__file__)
    return hashlib.sha256(b"".join(Path(f).read_bytes() for f in files)).hexdigest()[:12]


def run_jobs(jobs, call, save, workers: int, budget: float | None, spent: float) -> bool:
    """Run `call(job)` in parallel and `save` each report. False if it stopped at the budget.

    Calls already in flight finish, so spending can pass the budget by at most `workers` calls.
    """
    lock = threading.Lock()
    stop = threading.Event()

    def work(job) -> None:
        nonlocal spent
        if stop.is_set():
            return
        try:
            report = call(job)
        except BaseException:
            stop.set()  # do not keep paying once something is broken
            raise
        with lock:
            save(job, report)
            spent += report.cost_usd
            if budget is not None and spent >= budget:
                stop.set()

    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(work, job) for job in jobs]
    for future in futures:
        future.result()
    return not stop.is_set()


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser()
    add_dataset_args(parser)
    parser.add_argument("--modes", nargs="+", default=[m.value for m in Mode])
    parser.add_argument("--split", choices=["evaluation", "calibration"], default="evaluation")
    parser.add_argument("--limit", type=int, default=None, help="images per category")
    parser.add_argument("--per-class", type=int, help="good and defective images per category")
    parser.add_argument(
        "--flagged-only", action="store_true", help="only boards at or above the threshold"
    )
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--workers", type=int, default=4, help="parallel VLM calls")
    parser.add_argument("--max-cost-usd", type=float, help="stop at this cost; needed with Claude")
    parser.add_argument("--out", type=Path, default=Path("results"))
    parser.add_argument("--resume", type=Path, help="run folder to continue")
    args = parser.parse_args(argv)
    resolve_dataset_args(parser, args)
    if args.split == "evaluation" and args.flagged_only:
        parser.error("--flagged-only is for experiments on the calibration split")

    settings = get_settings()
    if settings.vlm_backend != "mock" and args.max_cost_usd is None:
        parser.error("--max-cost-usd is required with a paid VLM")
    calibrated = (
        calibrated_thresholds(args.categories, settings.models_dir)
        if settings.anomaly_backend == "patchcore"
        else {}
    )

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

    config = {
        "split": args.split,
        "dataset": args.dataset,
        "categories": args.categories,
        "modes": args.modes,
        "limit": args.limit,
        "per_class": args.per_class,
        "flagged_only": args.flagged_only,
        "seed": args.seed,
        "anomaly_backend": settings.anomaly_backend,
        "vlm_backend": settings.vlm_backend,
        "vlm_model": settings.vlm_model,
        "vlm_effort": settings.vlm_effort,
        "vlm_max_tokens": settings.vlm_max_tokens,
        "heatmap_peak_fraction": settings.heatmap_peak_fraction,
        "crop_padding": settings.crop_padding,
        "prompt_hash": _prompt_hash(),
        "thresholds": calibrated,
    }
    if args.resume:
        run_dir = args.resume
        previous = json.loads((run_dir / "run.json").read_text())
        changed = [k for k in config if config[k] != previous.get(k)]
        if changed:
            raise ValueError(f"Cannot resume {run_dir}: {', '.join(changed)} changed")
    else:
        run_dir = args.out / f"{args.split}-{datetime.now():%Y%m%d-%H%M%S}"
        run_dir.mkdir(parents=True)
        (run_dir / "run.json").write_text(json.dumps(config, indent=2) + "\n")

    pipeline = InspectionPipeline(
        build_detector(settings), build_vlm(settings), settings, load_thresholds(settings)
    )

    # PatchCore first and one image at a time, so its latency is not affected by parallel calls.
    detections = {}
    if {Mode.PATCHCORE_ONLY.value, Mode.HYBRID.value} & set(args.modes) or args.flagged_only:
        for category, images in selected.items():
            for index, item in enumerate(images):
                image = Image.open(item.path).convert("RGB")
                if index == 0:
                    pipeline.detect(image, category)  # loads the model; not timed
                detections[category, item.key] = pipeline.detect(image, category)
    for category, images in selected.items():
        if args.flagged_only:
            floor = pipeline.threshold(category)
            images = [i for i in images if detections[category, i.key].score >= floor]
        if args.per_class:
            images = take_per_class(images, args.per_class)
        selected[category] = images

    records = load_records(run_dir)
    done = {record_id(r) for r in records}
    jobs = [
        (category, item, Mode(mode))
        for mode in args.modes
        for category, images in selected.items()
        for item in images
        if (category, item.key, mode) not in done
    ]

    def call(job):
        category, item, mode = job
        image = Image.open(item.path).convert("RGB")
        return pipeline.run(image, category, mode, detections.get((category, item.key)))

    with (run_dir / "predictions.jsonl").open("a") as preds:

        def save(job, report) -> None:
            _, item, _ = job
            record = {
                "file": str(item.path),
                "key": item.key,
                "split": args.split,
                "is_defect": item.is_defect,
                "true_types": item.defect_types,
                **report.model_dump(mode="json"),
            }
            preds.write(json.dumps(record) + "\n")
            preds.flush()

        spent = sum(r["cost_usd"] for r in records)
        finished = run_jobs(jobs, call, save, args.workers, args.max_cost_usd, spent)

    records = load_records(run_dir)
    total = sum(r["cost_usd"] for r in records)
    if not finished and len(records) < len(done) + len(jobs):
        print(f"Stopped at ${total:.2f} (limit ${args.max_cost_usd}). Resume with --resume.")
        return
    write_summary(run_dir, records, config)
    print((run_dir / "summary.md").read_text())
    print(f"Spent ${total:.4f}. Results in {run_dir}")


COLUMNS = {
    "Boards": lambda s: str(s.n),
    "Recall (95% CI)": lambda s: f"{s.recall:.1%} ({s.recall_low:.0%}–{s.recall_high:.0%})",
    "Precision": lambda s: f"{s.precision:.1%}",
    "False alarms": lambda s: f"{s.false_alarm_rate:.1%}",
    "Type match": lambda s: "–" if s.type_match_rate is None else f"{s.type_match_rate:.1%}",
    "Uncertain": lambda s: f"{s.uncertain_rate:.1%}",
    "Recall if uncertain is reviewed": lambda s: f"{s.recall_with_review:.1%}",
    "VLM calls": lambda s: f"{s.vlm_call_rate:.0%}",
    "Cost per board": lambda s: f"${s.cost_per_board_usd:.4f}",
    "p50 latency": lambda s: f"{s.p50_latency_ms / 1000:.2f} s",
}
SENSITIVITY_COLUMNS = (
    "Recall (95% CI)",
    "Recall if uncertain is reviewed",
    "False alarms",
    "VLM calls",
    "Cost per board",
)


def _table(first: list[str], rows: list[tuple[list[str], object]], columns) -> list[str]:
    lines = [
        "| " + " | ".join([*first, *columns]) + " |",
        "|---" * (len(first) + len(columns)) + "|",
    ]
    for labels, summary in rows:
        cells = [COLUMNS[c](summary) for c in columns]
        lines.append("| " + " | ".join([*labels, *cells]) + " |")
    return lines


def write_summary(run_dir: Path, records: list[dict], config: dict) -> None:
    main_rows = summaries(records)
    order = [*config["categories"], ALL]
    ranked = sorted(main_rows, key=lambda k: (order.index(k[0]), config["modes"].index(k[1])))
    lines = [
        f"VLM: `{config['vlm_model']}` ({config['vlm_backend']}, effort {config['vlm_effort']}), "
        f"anomaly: {config['anomaly_backend']}, split: {config['split']}\n",
    ]
    if config["split"] == "calibration":
        lines.append("**Calibration split: for tuning only, do not report these numbers.**\n")
    lines += _table(["Category", "Mode"], [(list(k), main_rows[k]) for k in ranked], COLUMNS)

    output = {"modes": [{"category": c, "mode": m, **main_rows[c, m].as_dict()} for c, m in ranked]}
    if config["thresholds"] and {"patchcore_only", "hybrid"} <= set(config["modes"]):
        settings = {"main": {c: e["threshold"] for c, e in config["thresholds"].items()}}
        for name in next(iter(config["thresholds"].values()))["sensitivity"]:
            settings[name] = {c: e["sensitivity"][name] for c, e in config["thresholds"].items()}
        rows, output["sensitivity"] = [], []
        for name, thresholds in settings.items():
            result = summaries(at_thresholds(records, thresholds))
            for category in order:
                for mode in ("patchcore_only", "hybrid"):
                    summary = result[category, mode]
                    output["sensitivity"].append(
                        {"setting": name, "category": category, "mode": mode, **summary.as_dict()}
                    )
                    if category == ALL or mode == "hybrid":
                        rows.append(([category, name, mode], summary))
        rows.sort(key=lambda row: order.index(row[0][0]))
        lines += ["", "Threshold sensitivity, reusing the same VLM replies:\n"]
        lines += _table(["Category", "Threshold", "Mode"], rows, SENSITIVITY_COLUMNS)

    (run_dir / "summary.md").write_text("\n".join(lines) + "\n")
    (run_dir / "summary.json").write_text(json.dumps(output, indent=2) + "\n")


if __name__ == "__main__":
    main()
