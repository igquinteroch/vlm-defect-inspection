from evals.metrics import Sample, matches_any_type, summarize, type_matches


def s(is_defect, predicted, true_types=(), predicted_type=None):
    return Sample(is_defect, true_types, predicted, predicted_type, latency_ms=10.0)


def test_summary_counts():
    samples = [
        s(True, "defect", ("scratch_head",), "scratch"),  # TP, type match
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


def test_type_matching_is_loose():
    assert type_matches("scratch_head", "scratch")
    assert type_matches("color", "Color variation")
    assert not type_matches("crack", "contamination")
    assert not type_matches(None, "scratch")


def test_any_real_type_counts_on_multi_defect_boards():
    assert matches_any_type(("missing", "dirt"), "missing component")
    assert matches_any_type(("missing", "dirt"), "Dirt")
    assert not matches_any_type(("missing", "dirt"), "scratch")
    assert not matches_any_type((), "scratch")
    assert not matches_any_type(("missing",), None)


def test_empty_is_safe():
    assert summarize([]).accuracy == 0.0
