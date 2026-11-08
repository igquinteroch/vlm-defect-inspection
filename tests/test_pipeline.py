from inspector.schemas import Mode, Verdict


def test_hybrid_skips_vlm_on_clean_part(pipeline, clean_image):
    report = pipeline.run(clean_image, "screw", Mode.HYBRID)
    assert report.verdict == Verdict.OK
    assert report.bbox is None
    assert report.vlm_confidence is None  # VLM was never called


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
