"""Thresholds, threshold sensitivity, cost limit, estimate and run comparison. No models or API."""

from types import SimpleNamespace

import pytest

from evals.compare_runs import compare
from evals.estimate import estimate
from evals.records import at_thresholds, summaries
from evals.run_eval import run_jobs
from scripts.choose_thresholds import choose, highest_threshold


def record(key, mode="hybrid", score=0.9, defect=True, verdict="defect", kind="melt", cost=0.01):
    return {
        "category": "pcb1",
        "key": key,
        "mode": mode,
        "is_defect": defect,
        "true_types": ["melt"] if defect else [],
        "verdict": verdict,
        "defect_type": kind if verdict == "defect" else None,
        "anomaly_score": score,
        "anomaly_threshold": 0.4,
        "latency_ms": 50.0 if mode == "patchcore_only" else 3000.0,
        "cost_usd": cost if mode != "patchcore_only" else 0.0,
        "vlm_called": mode != "patchcore_only",
    }


def test_threshold_is_the_highest_that_reaches_the_recall():
    scores = [0.4005 + i / 100 for i in range(30)]
    assert highest_threshold(scores, 0.98) == 0.4  # 30 defects: none can be missed
    assert highest_threshold(scores, 0.95) == 0.41  # one can
    result = choose(scores, [0.1, 0.2, 0.45, 0.5])
    assert result["calibration_recall"] == 1.0
    assert result["calibration_false_alarm_rate"] == 0.5
    assert all(t >= result["threshold"] for t in result["sensitivity"].values())


def test_higher_threshold_reuses_replies_and_saves_calls():
    records = [
        record("a", score=0.9),
        record("b", score=0.45),
        record("c", score=0.45, defect=False),  # a false alarm the VLM did not filter
        record("d", score=0.9, defect=False, verdict="ok"),
    ]
    records += [
        {**r, **record(r["key"], "patchcore_only", r["anomaly_score"], r["is_defect"])}
        for r in records
    ]
    result = summaries(at_thresholds(records, {"pcb1": 0.5}))
    hybrid, detector = result["all", "hybrid"], result["all", "patchcore_only"]
    assert (hybrid.recall, hybrid.false_alarm_rate, hybrid.vlm_call_rate) == (0.5, 0.0, 0.5)
    assert hybrid.cost_per_board_usd == pytest.approx(0.005)
    assert hybrid.p50_latency_ms in (50.0, 3000.0)
    assert (detector.recall, detector.false_alarm_rate) == (0.5, 0.5)
    with pytest.raises(ValueError, match="below"):
        at_thresholds(records, {"pcb1": 0.3})


def test_run_stops_at_the_cost_limit():
    saved = []
    finished = run_jobs(
        range(100),
        lambda job: SimpleNamespace(cost_usd=1.0),
        lambda job, report: saved.append(job),
        workers=2,
        budget=5.0,
        spent=2.0,
    )
    assert not finished
    assert 3 <= len(saved) <= 4  # up to one extra call per other worker


def test_estimate_uses_measured_calls_and_cost():
    records = [record("a"), record("b"), {**record("c"), "vlm_called": False, "cost_usd": 0.0}]
    (row,) = estimate(records, {"pcb1": 300})
    assert (round(row["calls"]), row["max_calls"]) == (200, 300)
    assert row["cost"] == pytest.approx(2.0) and row["max_cost"] == pytest.approx(3.0)


def test_compare_counts_changed_replies():
    a = [record("a"), record("b"), record("c", defect=False)]
    b = [record("a", kind="bent"), record("b"), record("c", defect=False, verdict="ok")]
    result = compare(a, b)["hybrid"]
    assert (result["boards"], result["verdict_changed"], result["type_changed"]) == (3, 1, 1)
    assert result["a"]["false_alarms_filtered"] == "0/1"
    assert result["b"]["false_alarms_filtered"] == "1/1"
    assert result["b"]["type_match"] == "1/2"
