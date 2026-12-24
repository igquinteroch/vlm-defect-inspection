import time
from dataclasses import dataclass
from functools import partial
from pathlib import Path

import numpy as np
from PIL import Image

from inspector import regions
from inspector.anomaly.base import AnomalyDetector
from inspector.config import Settings
from inspector.datasets import IMAGE_EXTENSIONS
from inspector.lines import LineConfig, default_line
from inspector.schemas import BBox, InspectionReport, Mode, Severity, Verdict, VLMResult
from inspector.vlm import prompts
from inspector.vlm.base import VLMClient


@dataclass(frozen=True)
class Detection:
    score: float
    bbox: BBox | None  # padded region to show the VLM
    latency_ms: float
    anomaly_map: np.ndarray | None = None  # only on request: it is as large as the photo


class InspectionPipeline:
    def __init__(
        self,
        detector: AnomalyDetector,
        vlm: VLMClient,
        settings: Settings,
        thresholds: dict[str, float] | None = None,
    ):
        self.detector = detector
        self.vlm = vlm
        self.settings = settings
        self.thresholds = thresholds or {}

    def threshold(self, category: str) -> float:
        return self.thresholds.get(category, self.settings.anomaly_threshold)

    def detect(self, image: Image.Image, category: str, keep_map: bool = False) -> Detection:
        start = time.perf_counter()
        result = self.detector.predict(image, category)
        bbox = regions.heatmap_to_bbox(result.anomaly_map, self.settings.heatmap_peak_fraction)
        if bbox is not None:
            bbox = regions.pad_bbox(bbox, self.settings.crop_padding, image.width, image.height)
        anomaly_map = result.anomaly_map if keep_map else None
        return Detection(result.score, bbox, _ms_since(start), anomaly_map)

    def run(
        self,
        image: Image.Image,
        category: str,
        mode: Mode,
        detection: Detection | None = None,
        line: LineConfig | None = None,
    ) -> InspectionReport:
        """`detection` reuses an earlier detect() on the same image; its time still counts.

        `line` is the product line's own configuration; by default, the one evaluated in Phase 2.
        """
        line = line or default_line(
            category, self.threshold(category), partial(self._load_references, category)
        )
        start = time.perf_counter()
        reused_ms = 0.0
        if mode in (Mode.PATCHCORE_ONLY, Mode.HYBRID):
            if detection is None:
                detection = self.detect(image, category)
            else:
                reused_ms = detection.latency_ms
        match mode:
            case Mode.PATCHCORE_ONLY:
                report = self._patchcore_only(detection, line)
            case Mode.VLM_ONLY:
                report = self._vlm_only(image, line)
            case Mode.VLM_FEWSHOT:
                report = self._fewshot(image, line)
            case Mode.HYBRID:
                report = self._hybrid(image, line, detection)
        report.latency_ms = round(reused_ms + _ms_since(start), 1)
        return report

    # --- strategies -------------------------------------------------------------------

    def _patchcore_only(self, detection: Detection, line: LineConfig) -> InspectionReport:
        flagged = detection.score >= line.threshold
        return InspectionReport(
            mode=Mode.PATCHCORE_ONLY,
            category=line.id,
            verdict=Verdict.DEFECT if flagged else Verdict.OK,
            anomaly_score=detection.score,
            anomaly_threshold=line.threshold,
            bbox=detection.bbox if flagged else None,
            description="Anomaly above threshold." if flagged else "No anomaly above threshold.",
        )

    def _vlm_only(self, image: Image.Image, line: LineConfig) -> InspectionReport:
        result = self.vlm.inspect(
            [("Board to inspect", image)], prompts.vlm_only_prompt(line), list(line.defect_types)
        )
        return _from_vlm(result, Mode.VLM_ONLY, line.id)

    def _fewshot(self, image: Image.Image, line: LineConfig) -> InspectionReport:
        refs = line.load_references()
        images = [(f"Reference {i} (good board)", ref) for i, ref in enumerate(refs, start=1)]
        result = self.vlm.inspect(
            [*images, ("Board to inspect", image)],
            prompts.fewshot_prompt(line),
            list(line.defect_types),
            shared_images=len(refs),
        )
        return _from_vlm(result, Mode.VLM_FEWSHOT, line.id)

    def _hybrid(
        self, image: Image.Image, line: LineConfig, detection: Detection
    ) -> InspectionReport:
        threshold = line.threshold
        # Below threshold: the anomaly model says OK and we skip the (slow, paid) VLM call.
        if detection.score < threshold:
            return InspectionReport(
                mode=Mode.HYBRID,
                category=line.id,
                verdict=Verdict.OK,
                anomaly_score=detection.score,
                anomaly_threshold=threshold,
                description="No anomaly above threshold.",
            )

        # The VLM input must not depend on the threshold: the evals reuse these replies to report
        # the hybrid at higher thresholds.
        bbox = detection.bbox or BBox(x0=0, y0=0, x1=image.width, y1=image.height)
        result = self.vlm.inspect(
            [
                ("Full board, flagged region outlined in red", regions.outline(image, bbox)),
                ("Zoomed crop of the flagged region", regions.crop(image, bbox)),
            ],
            prompts.hybrid_prompt(line, detection.score),
            list(line.defect_types),
        )
        report = _from_vlm(result, Mode.HYBRID, line.id)
        report.anomaly_score = detection.score
        report.anomaly_threshold = threshold
        report.bbox = bbox
        return report

    def _load_references(self, category: str, k: int = 2) -> list[Image.Image]:
        folder = Path(self.settings.reference_images_dir) / category
        if not folder.is_dir():
            return []
        paths = sorted(p for p in folder.iterdir() if p.suffix.lower() in IMAGE_EXTENSIONS)
        return [Image.open(p).convert("RGB") for p in paths[:k]]


def _ms_since(start: float) -> float:
    return (time.perf_counter() - start) * 1000


def _from_vlm(result: VLMResult, mode: Mode, category: str) -> InspectionReport:
    finding = result.finding
    is_defect = finding.verdict == Verdict.DEFECT
    return InspectionReport(
        mode=mode,
        category=category,
        verdict=finding.verdict,
        defect_type=finding.defect_type if is_defect else None,
        location=finding.location if is_defect else None,
        severity=finding.severity if is_defect else Severity.NONE,
        description=finding.description,
        vlm_confidence=finding.confidence,
        vlm_called=True,
        vlm_usage=result.usage,
        cost_usd=result.usage.cost_usd,
    )
