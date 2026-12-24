"""Read predictions back and turn them into metrics, also at other thresholds."""

import json
from pathlib import Path

from evals.metrics import Sample, Summary, summarize
from inspector.schemas import Mode

ALL = "all"


def load_records(run_dir: Path) -> list[dict]:
    path = Path(run_dir) / "predictions.jsonl"
    return [json.loads(line) for line in path.read_text().splitlines()] if path.is_file() else []


def record_id(record: dict) -> tuple[str, str, str]:
    return record["category"], record["key"], record["mode"]


def to_sample(r: dict) -> Sample:
    return Sample(
        is_defect=r["is_defect"],
        true_types=tuple(r["true_types"]),
        predicted=r["verdict"],
        predicted_type=r["defect_type"],
        latency_ms=r["latency_ms"],
        cost_usd=r["cost_usd"],
        vlm_called=r["vlm_called"],
    )


def at_thresholds(records: list[dict], thresholds: dict[str, float]) -> list[dict]:
    """patchcore_only and hybrid records as they would be with higher thresholds, with no new calls.

    Boards below the new threshold are passed as OK without a VLM call. The rest keep their reply,
    which does not depend on the threshold.
    """
    detector_ms = {
        (r["category"], r["key"]): r["latency_ms"]
        for r in records
        if r["mode"] == Mode.PATCHCORE_ONLY
    }
    result = []
    for r in records:
        if r["mode"] not in (Mode.PATCHCORE_ONLY, Mode.HYBRID):
            continue
        threshold = thresholds[r["category"]]
        if threshold < r["anomaly_threshold"]:
            raise ValueError(f"{r['category']}: {threshold} is below the threshold of the run")
        r = {**r, "anomaly_threshold": threshold}
        if r["anomaly_score"] < threshold:
            ms = detector_ms.get((r["category"], r["key"]), r["latency_ms"])
            r |= {"verdict": "ok", "defect_type": None, "cost_usd": 0.0, "vlm_called": False}
            r["latency_ms"] = ms
        result.append(r)
    return result


def summaries(records: list[dict]) -> dict[tuple[str, str], Summary]:
    """(category, mode) -> metrics, plus category "all" pooling every board."""
    groups: dict[tuple[str, str], list[Sample]] = {}
    for r in records:
        for category in (r["category"], ALL):
            groups.setdefault((category, r["mode"]), []).append(to_sample(r))
    return {key: summarize(samples) for key, samples in groups.items()}
