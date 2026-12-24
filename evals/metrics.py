"""Metrics for comparing inspection strategies.

Ground truth comes from inspector.datasets. A VisA board can have several defect types at once,
while a report names one, so naming any of the real types counts as a match. Types are ids from
inspector.catalog, compared exactly; "other" never matches a VisA type.
"""

import math
from collections import Counter
from dataclasses import asdict, dataclass


@dataclass
class Sample:
    is_defect: bool  # ground truth
    true_types: tuple[str, ...]  # ground-truth defect types, empty for good parts
    predicted: str  # "ok" | "defect" | "uncertain"
    predicted_type: str | None
    latency_ms: float
    cost_usd: float = 0.0
    vlm_called: bool = False


@dataclass
class Summary:
    n: int
    accuracy: float
    precision: float
    recall: float  # share of real defects caught: the number a QA manager cares about most
    recall_low: float  # 95% Wilson interval
    recall_high: float
    f1: float
    false_alarm_rate: float  # good parts flagged as defects (hallucinated defects)
    uncertain_rate: float
    recall_with_review: float  # if a person correctly resolves every "uncertain" board
    review_rate_good: float  # good parts flagged or uncertain: what a person would have to look at
    type_match_rate: float | None  # among caught defects, names a real type; None if none named
    majority_type_rate: float | None  # same, if it always answered the most common type
    vlm_call_rate: float
    cost_per_board_usd: float
    total_cost_usd: float
    p50_latency_ms: float
    p95_latency_ms: float

    def as_dict(self) -> dict:
        return {k: round(v, 5) if isinstance(v, float) else v for k, v in asdict(self).items()}


def _safe_div(a: float, b: float) -> float:
    return a / b if b else 0.0


def _percentile(values: list[float], q: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, round(q * (len(ordered) - 1)))
    return ordered[idx]


def wilson_interval(successes: int, n: int, z: float = 1.96) -> tuple[float, float]:
    """95% confidence interval for a proportion; still sensible near 0% and 100%."""
    if n == 0:
        return 0.0, 0.0
    p = successes / n
    center = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return max(0.0, center - half), min(1.0, center + half)


def type_matches(true_types: tuple[str, ...], predicted_type: str | None) -> bool:
    return predicted_type in true_types


def summarize(samples: list[Sample]) -> Summary:
    # "uncertain" is counted as NOT flagged: in production it would go to a human,
    # but for detection metrics an unflagged defect is still a miss.
    n = len(samples)
    bad = [s for s in samples if s.is_defect]
    good = [s for s in samples if not s.is_defect]
    caught = [s for s in bad if s.predicted == "defect"]
    tp, fp = len(caught), sum(s.predicted == "defect" for s in good)
    tn = len(good) - fp

    precision = _safe_div(tp, tp + fp)
    recall = _safe_div(tp, len(bad))
    recall_low, recall_high = wilson_interval(tp, len(bad))
    latencies = [s.latency_ms for s in samples]

    type_match = majority = None
    if any(s.predicted_type for s in caught):
        type_match = sum(type_matches(s.true_types, s.predicted_type) for s in caught) / tp
        counts = Counter(t for s in caught for t in set(s.true_types))
        majority = max(counts.values()) / tp

    cost = sum(s.cost_usd for s in samples)
    return Summary(
        n=n,
        accuracy=_safe_div(tp + tn, n),
        precision=precision,
        recall=recall,
        recall_low=recall_low,
        recall_high=recall_high,
        f1=_safe_div(2 * precision * recall, precision + recall),
        false_alarm_rate=_safe_div(fp, len(good)),
        uncertain_rate=_safe_div(sum(s.predicted == "uncertain" for s in samples), n),
        recall_with_review=_safe_div(sum(s.predicted != "ok" for s in bad), len(bad)),
        review_rate_good=_safe_div(sum(s.predicted != "ok" for s in good), len(good)),
        type_match_rate=type_match,
        majority_type_rate=majority,
        vlm_call_rate=_safe_div(sum(s.vlm_called for s in samples), n),
        cost_per_board_usd=_safe_div(cost, n),
        total_cost_usd=cost,
        p50_latency_ms=_percentile(latencies, 0.5),
        p95_latency_ms=_percentile(latencies, 0.95),
    )
