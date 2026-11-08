import time
from pathlib import Path

from PIL import Image

from inspector import regions
from inspector.anomaly.base import AnomalyDetector
from inspector.config import Settings
from inspector.schemas import InspectionReport, Mode, Severity, Verdict, VLMFinding
from inspector.vlm import prompts
from inspector.vlm.base import VLMClient

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".bmp"}


class InspectionPipeline:
    def __init__(self, detector: AnomalyDetector, vlm: VLMClient, settings: Settings):
        self.detector = detector
        self.vlm = vlm
        self.settings = settings

    def run(self, image: Image.Image, category: str, mode: Mode) -> InspectionReport:
        start = time.perf_counter()
        match mode:
            case Mode.VLM_ONLY:
                report = self._vlm_only(image, category)
            case Mode.VLM_FEWSHOT:
                report = self._fewshot(image, category)
            case Mode.HYBRID:
                report = self._hybrid(image, category)
        report.latency_ms = round((time.perf_counter() - start) * 1000, 1)
        return report

    # --- strategies -------------------------------------------------------------------

    def _vlm_only(self, image: Image.Image, category: str) -> InspectionReport:
        finding = self.vlm.inspect([image], prompts.vlm_only_prompt(category))
        return _from_finding(finding, Mode.VLM_ONLY, category)

    def _fewshot(self, image: Image.Image, category: str) -> InspectionReport:
        refs = self._load_references(category)
        finding = self.vlm.inspect([*refs, image], prompts.fewshot_prompt(category, len(refs)))
        return _from_finding(finding, Mode.VLM_FEWSHOT, category)

    def _hybrid(self, image: Image.Image, category: str) -> InspectionReport:
        s = self.settings
        result = self.detector.predict(image, category)

        # Below threshold: the anomaly model says OK and we skip the (slow, paid) VLM call.
        if result.score < s.anomaly_threshold:
            return InspectionReport(
                mode=Mode.HYBRID,
                category=category,
                verdict=Verdict.OK,
                anomaly_score=result.score,
                description="No anomaly above threshold.",
            )

        bbox = regions.heatmap_to_bbox(result.anomaly_map, s.heatmap_threshold)
        if bbox is None:  # high image score but no localized region: let the VLM see it all
            finding = self.vlm.inspect([image], prompts.hybrid_prompt(category, result.score))
            return _from_finding(finding, Mode.HYBRID, category, score=result.score)

        bbox = regions.pad_bbox(bbox, s.crop_padding, image.width, image.height)
        images = [regions.outline(image, bbox), regions.crop(image, bbox)]
        finding = self.vlm.inspect(images, prompts.hybrid_prompt(category, result.score))
        return _from_finding(finding, Mode.HYBRID, category, score=result.score, bbox=bbox)

    def _load_references(self, category: str, k: int = 2) -> list[Image.Image]:
        folder = Path(self.settings.reference_images_dir) / category
        if not folder.is_dir():
            return []
        paths = sorted(p for p in folder.iterdir() if p.suffix.lower() in IMAGE_EXTENSIONS)
        return [Image.open(p).convert("RGB") for p in paths[:k]]


def _from_finding(
    finding: VLMFinding, mode: Mode, category: str, score=None, bbox=None
) -> InspectionReport:
    is_defect = finding.verdict == Verdict.DEFECT
    return InspectionReport(
        mode=mode,
        category=category,
        verdict=finding.verdict,
        anomaly_score=score,
        bbox=bbox,
        defect_type=finding.defect_type if is_defect else None,
        location=finding.location if is_defect else None,
        severity=finding.severity if is_defect else Severity.NONE,
        description=finding.description,
        vlm_confidence=finding.confidence,
    )
