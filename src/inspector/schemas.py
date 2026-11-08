from enum import StrEnum

from pydantic import BaseModel, Field


class Mode(StrEnum):
    """Inspection strategies compared in the evals."""

    VLM_ONLY = "vlm_only"  # the VLM sees the raw image, nothing else
    VLM_FEWSHOT = "vlm_fewshot"  # the VLM also sees reference "good" images
    HYBRID = "hybrid"  # anomaly model localizes, the VLM explains the flagged region


class Verdict(StrEnum):
    OK = "ok"
    DEFECT = "defect"
    UNCERTAIN = "uncertain"


class Severity(StrEnum):
    NONE = "none"
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class BBox(BaseModel):
    x0: int
    y0: int
    x1: int
    y1: int


class VLMFinding(BaseModel):
    """Structured output the VLM must return (validated before it reaches the user)."""

    verdict: Verdict
    defect_type: str | None = Field(None, description="e.g. scratch, crack, contamination")
    location: str | None = Field(None, description="Plain-language location on the part")
    severity: Severity = Severity.NONE
    description: str = ""
    confidence: float = Field(0.5, ge=0.0, le=1.0)


class InspectionReport(BaseModel):
    """What the API returns."""

    mode: Mode
    category: str
    verdict: Verdict
    anomaly_score: float | None = None
    bbox: BBox | None = None
    defect_type: str | None = None
    location: str | None = None
    severity: Severity = Severity.NONE
    description: str = ""
    vlm_confidence: float | None = None
    latency_ms: float = 0.0
