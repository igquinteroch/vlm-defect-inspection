from dataclasses import replace

from inspector.anomaly.mock import MockDetector
from inspector.catalog import DEFECT_CATALOG
from inspector.pipeline import InspectionPipeline
from inspector.schemas import Mode, Verdict
from inspector.thresholds import load_thresholds
from inspector.vlm.mock import MockVLM


def test_hybrid_skips_vlm_on_clean_part(pipeline, clean_image):
    report = pipeline.run(clean_image, "screw", Mode.HYBRID)
    assert report.verdict == Verdict.OK
    assert report.bbox is None
    assert not report.vlm_called and report.cost_usd == 0


def test_hybrid_localizes_defect(pipeline, defect_image):
    report = pipeline.run(defect_image, "screw", Mode.HYBRID)
    assert report.verdict == Verdict.DEFECT
    assert report.bbox is not None
    # padded box must contain the dark square at x 50-90, y 40-70
    assert report.bbox.x0 <= 50 and report.bbox.x1 >= 90
    assert report.bbox.y0 <= 40 and report.bbox.y1 >= 70


def test_vlm_only_runs(pipeline, defect_image):
    report = pipeline.run(defect_image, "screw", Mode.VLM_ONLY)
    assert report.mode == Mode.VLM_ONLY
    assert report.latency_ms >= 0


def test_fewshot_without_references_still_runs(pipeline, defect_image):
    report = pipeline.run(defect_image, "screw", Mode.VLM_FEWSHOT)
    assert report.mode == Mode.VLM_FEWSHOT


def test_patchcore_only_uses_the_line_threshold_and_no_vlm(settings, defect_image):
    detector, vlm = MockDetector(), MockVLM()
    score = detector.predict(defect_image, "pcb1").score
    for threshold, verdict in ((score, Verdict.DEFECT), (score + 0.01, Verdict.OK)):
        pipeline = InspectionPipeline(detector, vlm, settings, {"pcb1": threshold})
        report = pipeline.run(defect_image, "pcb1", Mode.PATCHCORE_ONLY)
        assert report.verdict == verdict
        assert not report.vlm_called


def test_report_names_a_type_from_the_catalog(pipeline, defect_image):
    report = pipeline.run(defect_image, "pcb4", Mode.HYBRID)
    assert report.defect_type in DEFECT_CATALOG["pcb4"]
    assert report.vlm_called and report.vlm_usage.model == "mock"


def test_reused_detection_counts_its_time(pipeline, defect_image):
    detection = replace(pipeline.detect(defect_image, "pcb1"), latency_ms=5000.0)
    report = pipeline.run(defect_image, "pcb1", Mode.HYBRID, detection)
    assert report.latency_ms >= 5000


def test_mock_detector_ignores_calibrated_thresholds(settings, tmp_path):
    path = tmp_path / "t.json"
    path.write_text('{"categories": {"pcb1": {"threshold": 0.4}}}')
    assert load_thresholds(settings, path) == {}
    real = settings.model_copy(update={"anomaly_backend": "patchcore"})
    assert load_thresholds(real, path) == {"pcb1": 0.4}
