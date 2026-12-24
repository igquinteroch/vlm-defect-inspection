from enum import StrEnum

from pydantic import BaseModel, Field


class Mode(StrEnum):
    """Inspection strategies compared in the evals."""

    PATCHCORE_ONLY = "patchcore_only"  # baseline: the anomaly score alone decides, no VLM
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
    defect_type: str | None = Field(None, description="An id from the line's defect catalog")
    location: str | None = Field(None, description="Plain-language location on the part")
    severity: Severity = Severity.NONE
    description: str = ""
    confidence: float = Field(0.5, ge=0.0, le=1.0)


class VLMUsage(BaseModel):
    """Tokens and estimated cost of one VLM call."""

    model: str
    input_tokens: int = 0  # not cached
    output_tokens: int = 0  # includes thinking
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0
    cost_usd: float = 0.0


class VLMResult(BaseModel):
    finding: VLMFinding
    usage: VLMUsage


class InspectionReport(BaseModel):
    """What the pipeline returns for one image."""

    mode: Mode
    category: str
    verdict: Verdict
    anomaly_score: float | None = None
    anomaly_threshold: float | None = None  # the score from which this line's boards are flagged
    bbox: BBox | None = None
    defect_type: str | None = None
    location: str | None = None
    severity: Severity = Severity.NONE
    description: str = ""
    vlm_confidence: float | None = None
    vlm_called: bool = False  # hybrid skips the VLM below the threshold
    vlm_usage: VLMUsage | None = None
    cost_usd: float = 0.0  # estimated VLM cost of this inspection
    latency_ms: float = 0.0
