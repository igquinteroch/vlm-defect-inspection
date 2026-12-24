import pytest

from evals.metrics import Sample, summarize, type_matches, wilson_interval


def s(is_defect, predicted, true_types=(), predicted_type=None):
    return Sample(is_defect, true_types, predicted, predicted_type, latency_ms=10.0)


def test_summary_counts():
    samples = [
        s(True, "defect", ("scratch", "dirt"), "scratch"),  # TP, type match
        s(True, "uncertain", ("thread_side",)),  # FN
        s(False, "defect", (), "crack"),  # FP (false alarm)
        s(False, "ok"),  # TN
    ]
    summary = summarize(samples)
    assert summary.recall == 0.5
    assert summary.precision == 0.5
    assert summary.false_alarm_rate == 0.5
    assert summary.uncertain_rate == 0.25
    assert summary.type_match_rate == 1.0


def test_types_match_by_catalog_id():
    assert type_matches(("missing", "dirt"), "dirt")
    assert not type_matches(("missing",), "missing component")
    assert not type_matches(("missing",), "other")
    assert not type_matches(("missing",), None)
    assert not type_matches((), None)


def test_cost_calls_and_review():
    samples = [
        Sample(True, ("melt",), "defect", "melt", 10.0, cost_usd=0.02, vlm_called=True),
        Sample(True, ("melt",), "uncertain", None, 10.0, cost_usd=0.01, vlm_called=True),
        Sample(False, (), "ok", None, 10.0),
        Sample(False, (), "ok", None, 10.0),
    ]
    summary = summarize(samples)
    assert summary.cost_per_board_usd == pytest.approx(0.0075)
    assert summary.vlm_call_rate == 0.5
    assert (summary.recall, summary.recall_with_review) == (0.5, 1.0)


def test_no_type_match_without_types():
    assert summarize([s(True, "defect", ("melt",))]).type_match_rate is None


def test_wilson_interval():
    low, high = wilson_interval(70, 70)
    assert low == pytest.approx(0.948, abs=0.001) and high == pytest.approx(1.0)


def test_empty_is_safe():
    assert summarize([]).accuracy == 0.0
