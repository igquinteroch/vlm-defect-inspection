"""Metrics for comparing inspection strategies.

Ground truth comes from inspector.datasets. A VisA board can have several defect types at once,
while a report names one, so naming any of the real types counts as a match.
"""

from dataclasses import asdict, dataclass


@dataclass
class Sample:
    is_defect: bool  # ground truth
    true_types: tuple[str, ...]  # ground-truth defect types, empty for good parts
    predicted: str  # "ok" | "defect" | "uncertain"
    predicted_type: str | None
    latency_ms: float


@dataclass
class Summary:
    n: int
    accuracy: float
    precision: float
    recall: float  # share of real defects caught: the number a QA manager cares about most
    f1: float
    false_alarm_rate: float  # good parts flagged as defects (hallucinated defects)
    uncertain_rate: float
    type_match_rate: float  # among caught defects, how often it names a real defect type
    p50_latency_ms: float
    p95_latency_ms: float

    def as_dict(self) -> dict:
        return {k: round(v, 4) if isinstance(v, float) else v for k, v in asdict(self).items()}


def _safe_div(a: float, b: float) -> float:
    return a / b if b else 0.0


def _percentile(values: list[float], q: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, round(q * (len(ordered) - 1)))
    return ordered[idx]


def matches_any_type(true_types: tuple[str, ...], predicted_type: str | None) -> bool:
    return any(type_matches(t, predicted_type) for t in true_types)


def type_matches(true_type: str | None, predicted_type: str | None) -> bool:
    """Loose match: dataset labels like 'missing' or 'scratch_head' vs a VLM's 'missing part'."""
    if not true_type or not predicted_type:
        return False
    t = true_type.lower().replace("_", " ")
    p = predicted_type.lower().replace("_", " ")
    return p in t or t in p or bool(set(t.split()) & set(p.split()))


def summarize(samples: list[Sample]) -> Summary:
    # "uncertain" is counted as NOT flagged: in production it would go to a human,
    # but for detection metrics an unflagged defect is still a miss.
    tp = sum(s.is_defect and s.predicted == "defect" for s in samples)
    fp = sum(not s.is_defect and s.predicted == "defect" for s in samples)
    fn = sum(s.is_defect and s.predicted != "defect" for s in samples)
    tn = sum(not s.is_defect and s.predicted != "defect" for s in samples)
    n_good = sum(not s.is_defect for s in samples)

    precision = _safe_div(tp, tp + fp)
    recall = _safe_div(tp, tp + fn)
    caught = [s for s in samples if s.is_defect and s.predicted == "defect"]
    latencies = [s.latency_ms for s in samples]

    return Summary(
        n=len(samples),
        accuracy=_safe_div(tp + tn, len(samples)),
        precision=precision,
        recall=recall,
        f1=_safe_div(2 * precision * recall, precision + recall),
        false_alarm_rate=_safe_div(fp, n_good),
        uncertain_rate=_safe_div(sum(s.predicted == "uncertain" for s in samples), len(samples)),
        type_match_rate=_safe_div(
            sum(matches_any_type(s.true_types, s.predicted_type) for s in caught), len(caught)
        ),
        p50_latency_ms=_percentile(latencies, 0.5),
        p95_latency_ms=_percentile(latencies, 0.95),
    )
