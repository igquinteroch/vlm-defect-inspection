"""Request and response bodies. Their descriptions are the API documentation."""

import uuid
from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from inspector.catalog import OTHER
from inspector.db.models import Batch, Inspection, InspectionStatus, ProductLine, Source
from inspector.schemas import BBox, Severity, Verdict
from inspector.services.filters import ReviewStatus, effective_status
from inspector.services.metrics import Stats

PREFIX = "/api/v1"

LineMode = Literal["vlm_fewshot", "hybrid"]
OperatorVerdict = Literal["ok", "defect"]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
DefectTypeId = Annotated[
    str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9 _-]*$", min_length=1, max_length=50)
]


class ErrorOut(BaseModel):
    detail: str = Field(description="What went wrong, in plain language.")


class AccessOut(BaseModel):
    admin: bool = Field(
        description="Whether this request can change things and read everything. Always true when "
        "the API does not run as a public demo."
    )
    daily_limit: int | None = Field(
        description="Boards a visitor can inspect per day. Null without a limit."
    )
    remaining_today: int | None = Field(
        description="Boards this visitor can still inspect today, given their own limit and the "
        "one shared by all visitors. Null without a limit."
    )
    visitor_retention_days: int | None = Field(
        description="Days until a visitor's photos and results are deleted. Null if they are kept."
    )


class WarmUpOut(BaseModel):
    status: Literal["ready", "loading", "failed"] = Field(
        description="`ready`: the next inspection does not wait for the models. `loading`: still "
        "not ready after 4 minutes. `failed`: they could not load; asking again tries again."
    )
    seconds: float | None = Field(description="What the load took. Null unless it is ready.")


# --- product lines ------------------------------------------------------------------------


class DefectTypeSchema(BaseModel):
    id: DefectTypeId = Field(
        description="Stable id used in reports and metrics.", examples=["melt"]
    )
    description: Text = Field(
        description="What the defect looks like. The VLM reads this text.",
        examples=["excess or spilled solder: blobs, splashes or bridges"],
    )


class ReferenceImageOut(BaseModel):
    id: uuid.UUID
    url: str = Field(description="Path of the photo, relative to the API host.")


class ProductLineOut(BaseModel):
    id: str = Field(examples=["pcb1"])
    name: str = Field(examples=["PCB1"])
    mode: LineMode = Field(
        description="`vlm_fewshot`: the VLM compares every board with the reference images. "
        "`hybrid`: PatchCore filters first and the VLM only sees the boards it flags; cheaper and "
        "with fewer false alarms, but it misses more defects."
    )
    anomaly_threshold: float = Field(
        description="PatchCore score from which `hybrid` sends a board to the VLM. It does not "
        "affect the verdict in `vlm_fewshot`."
    )
    vlm_model: str = Field(examples=["claude-sonnet-5-6"])
    good_board: str | None = Field(description="How a good board looks. The VLM reads this text.")
    active: bool = Field(description="Inactive lines keep their history and accept no new boards.")
    defect_types: list[DefectTypeSchema] = Field(
        description='The line\'s defect catalog. "other" is always accepted and is not listed.'
    )
    references: list[ReferenceImageOut] = Field(description="Photos of good boards.")
    updated_at: datetime

    @classmethod
    def of(cls, line: ProductLine) -> Self:
        return cls(
            id=line.id,
            name=line.name,
            mode=line.mode,
            anomaly_threshold=line.anomaly_threshold,
            vlm_model=line.vlm_model,
            good_board=line.good_board,
            active=line.active,
            defect_types=[
                DefectTypeSchema(id=t.id, description=t.description) for t in line.defect_types
            ],
            references=[
                ReferenceImageOut(
                    id=r.id, url=f"{PREFIX}/product-lines/{line.id}/references/{r.id}"
                )
                for r in line.references
            ],
            updated_at=line.updated_at,
        )


class ProductLineUpdate(BaseModel):
    """Only the fields that are sent change."""

    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={"examples": [{"mode": "hybrid", "anomaly_threshold": 0.45}]},
    )

    name: Name = None
    mode: LineMode = None
    anomaly_threshold: float = Field(None, ge=0, le=1)
    vlm_model: str = Field(None, description="A Claude model with a known price.")
    good_board: Text | None = None
    active: bool = None
    defect_types: list[DefectTypeSchema] = Field(
        None,
        max_length=30,
        description='Replaces the whole catalog, in this order. "other" is added by the system.',
    )

    @model_validator(mode="after")
    def _valid_catalog(self) -> Self:
        ids = [t.id for t in self.defect_types or []]
        if OTHER in ids:
            raise ValueError('"other" is always available and cannot be redefined')
        if len(ids) != len(set(ids)):
            raise ValueError("defect type ids must be unique")
        return self


# --- inspections --------------------------------------------------------------------------


class ReviewIn(BaseModel):
    """What the operator saw on the board, whatever the system said."""

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "verdict": "defect",
                    "defect_type": "melt",
                    "operator": "Operator 12",
                    "comment": "Solder bridge between pins 2 and 3",
                },
                {"verdict": "ok", "operator": "Operator 12", "comment": "Just dust"},
            ]
        }
    )

    verdict: OperatorVerdict = Field(description="`defect` or `ok`: an operator has to decide.")
    defect_type: str | None = Field(
        None,
        max_length=50,
        description='Required with `defect`: an id from the line\'s catalog, or "other". '
        "Not allowed with `ok`.",
    )
    operator: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
    ] = Field(description="Who decides. There are no user accounts in v1.")
    comment: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None = None

    @model_validator(mode="after")
    def _type_matches_verdict(self) -> Self:
        if self.verdict == "defect" and not self.defect_type:
            raise ValueError("defect_type is required when the verdict is defect")
        if self.verdict == "ok" and self.defect_type:
            raise ValueError("defect_type is not allowed when the verdict is ok")
        return self


class ReviewOut(BaseModel):
    verdict: OperatorVerdict
    defect_type: str | None
    operator: str
    comment: str | None
    created_at: datetime


class UsageOut(BaseModel):
    input_tokens: int = Field(description="Not cached.")
    output_tokens: int = Field(description="Includes the model's thinking.")
    cache_read_tokens: int
    cache_write_tokens: int


class InspectionOut(BaseModel):
    id: uuid.UUID
    product_line_id: str = Field(examples=["pcb1"])
    batch_id: uuid.UUID | None
    board_ref: str | None = Field(description="Serial number or file name given by the client.")
    source: Source = Field(
        description="`demo` boards come from the VisA evaluation: the results are real, while the "
        "dates and the operator decisions are simulated. `visitor` boards were sent to a public "
        "demo without the administration token and are deleted after some days."
    )
    created_at: datetime
    status: InspectionStatus = Field(
        description="`failed` means the system gave no result, so a person has to see the board."
    )
    error: str | None = Field(description="Why it failed.")

    mode: LineMode = Field(description="Mode used for this board. The line may have changed since.")
    vlm_model: str
    anomaly_threshold: float

    verdict: Verdict | None = Field(description="The system's verdict. Null if it failed.")
    defect_type: str | None = Field(description="The system's defect type.")
    location: str | None = Field(description="Where the defect is, in words, according to the VLM.")
    severity: Severity | None
    description: str
    vlm_confidence: float | None = Field(
        description="What the VLM says, from 0 to 1. Not calibrated."
    )

    review_status: ReviewStatus
    review: ReviewOut | None = Field(description="The operator's decision.")
    final_verdict: Verdict | None = Field(
        description="The operator's verdict if there is one, otherwise the system's."
    )
    final_defect_type: str | None

    image_url: str = Field(description="Path of the photo, relative to the API host.")
    heatmap_status: Literal["ready", "pending", "not_needed"] = Field(
        description="`pending`: ask for it with `POST /inspections/{id}/heatmap`. `not_needed`: "
        "the board did not go to review."
    )
    heatmap_url: str | None = Field(
        description="Transparent PNG to lay over the photo, scaled to the same size. Only for "
        "boards sent to review. A visual aid from PatchCore: it can disagree with the VLM and "
        "never changes the verdict."
    )
    anomaly_score: float | None = Field(
        description="PatchCore's score. In `vlm_fewshot` it comes with the heatmap."
    )
    bbox: BBox | None = Field(
        description="Most anomalous region according to PatchCore, in pixels of the photo."
    )

    vlm_called: bool = Field(description="False when `hybrid` passed the board without the VLM.")
    usage: UsageOut
    cost_usd: float = Field(description="Estimated VLM cost at list prices.")
    latency_ms: float | None = Field(description="Time to the verdict, without the heatmap.")

    @classmethod
    def of(cls, i: Inspection) -> Self:
        decision = i.decision
        status = effective_status(i)
        if decision:
            review_status = ReviewStatus.REVIEWED
        elif i.needs_review and status != InspectionStatus.PROCESSING:
            review_status = ReviewStatus.PENDING
        else:
            review_status = ReviewStatus.NOT_REQUIRED
        interrupted = status == InspectionStatus.FAILED and i.status != status
        base = f"{PREFIX}/inspections/{i.id}"
        return cls(
            id=i.id,
            product_line_id=i.product_line_id,
            batch_id=i.batch_id,
            board_ref=i.board_ref,
            source=i.source,
            created_at=i.created_at,
            status=status,
            error="The inspection was interrupted." if interrupted else i.error,
            mode=i.mode,
            vlm_model=i.vlm_model,
            anomaly_threshold=i.anomaly_threshold,
            verdict=i.verdict,
            defect_type=i.defect_type,
            location=i.location,
            severity=i.severity,
            description=i.description,
            vlm_confidence=i.vlm_confidence,
            review_status=review_status,
            review=ReviewOut(
                verdict=decision.verdict,
                defect_type=decision.defect_type,
                operator=decision.operator,
                comment=decision.comment,
                created_at=decision.created_at,
            )
            if decision
            else None,
            final_verdict=decision.verdict if decision else i.verdict,
            final_defect_type=decision.defect_type if decision else i.defect_type,
            image_url=f"{base}/image",
            heatmap_status="ready"
            if i.heatmap_key
            else "pending"
            if i.needs_review and status != InspectionStatus.PROCESSING
            else "not_needed",
            heatmap_url=f"{base}/heatmap" if i.heatmap_key else None,
            anomaly_score=i.anomaly_score,
            bbox=i.bbox,
            vlm_called=i.vlm_called,
            usage=UsageOut(
                input_tokens=i.input_tokens,
                output_tokens=i.output_tokens,
                cache_read_tokens=i.cache_read_tokens,
                cache_write_tokens=i.cache_write_tokens,
            ),
            cost_usd=i.cost_usd,
            latency_ms=i.latency_ms,
        )


class InspectionPage(BaseModel):
    items: list[InspectionOut]
    total: int = Field(description="Inspections that match the filters, in all pages.")
    limit: int
    offset: int


# --- batches ------------------------------------------------------------------------------


class BatchIn(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {"product_line_id": "pcb1", "name": "Shift A, Monday", "expected_boards": 20}
            ]
        }
    )

    product_line_id: str
    name: Name
    expected_boards: int = Field(ge=1, description="How many boards will be sent. 50 at most.")


class BatchOut(BaseModel):
    id: uuid.UUID
    product_line_id: str
    name: str
    source: Source
    created_at: datetime
    status: Literal["in_progress", "completed", "completed_with_failures"] = Field(
        description="`in_progress` until every expected board has finished."
    )
    expected_boards: int
    received: int = Field(description="Boards sent so far. The next three add up to it.")
    processing: int
    completed: int
    failed: int
    ok: int = Field(description="System verdicts among the completed boards.")
    defect: int
    uncertain: int
    pending_review: int
    cost_usd: float

    @classmethod
    def of(cls, batch: Batch, counts: dict) -> Self:
        finished = counts["completed"] + counts["failed"]
        status = "in_progress"
        if finished >= batch.expected_boards:
            status = "completed_with_failures" if counts["failed"] else "completed"
        return cls(
            id=batch.id,
            product_line_id=batch.product_line_id,
            name=batch.name,
            source=batch.source,
            created_at=batch.created_at,
            status=status,
            expected_boards=batch.expected_boards,
            **counts,
        )


class BatchDetail(BatchOut):
    failed_inspection_ids: list[uuid.UUID] = Field(
        description="Send each one to `POST /inspections/{inspection_id}/retry`."
    )


class BatchPage(BaseModel):
    items: list[BatchOut]
    total: int
    limit: int
    offset: int


# --- metrics ------------------------------------------------------------------------------


class StatsOut(BaseModel):
    """Rates go from 0 to 1 and are null when there is nothing to divide by."""

    model_config = ConfigDict(from_attributes=True)

    boards: int = Field(description="Boards inspected, failed ones included.")
    failed: int = Field(description="Boards without a result from the system.")
    defects: int = Field(
        description="Boards whose final verdict is `defect`: the operator's if there is one, "
        "otherwise the system's."
    )
    defect_rate: float | None = Field(description="defects ÷ boards")
    sent_to_review: int = Field(description="`defect`, `uncertain` and failed boards.")
    review_rate: float | None = Field(
        description="sent_to_review ÷ boards. The operators' workload: a false alarm costs a "
        "second look, not a scrapped board."
    )
    pending_review: int
    reviewed: int = Field(description="Boards with an operator decision.")
    confirmed_defects: int = Field(description="The system and the operator said `defect`.")
    false_alarms: int = Field(description="The system said `defect` and the operator `ok`.")
    missed_defects: int = Field(
        description="The system said `ok` and an operator found a defect. Only counts boards "
        "somebody labeled, so it is not the escape rate."
    )
    operator_defects: int = Field(
        description="Boards an operator marked as `defect`, whatever the system said."
    )
    confirmed_defect_rate: float | None = Field(
        description="operator_defects ÷ boards. Boards still waiting for review count as not "
        "confirmed, so recent periods can rise as operators catch up."
    )
    flags_reviewed: int = Field(
        description="Boards the system flagged as `defect` that an operator has decided: "
        "confirmed_defects + false_alarms."
    )
    flags_confirmed_rate: float | None = Field(
        description="confirmed_defects ÷ flags_reviewed. How often a flag was right, not the "
        "system's accuracy: it says nothing about the boards the system passed."
    )
    agreement_rate: float | None = Field(
        description="Share of reviewed boards where the operator agreed with the system's `ok` or "
        "`defect`. `uncertain` and failed boards are left out. Mostly flagged boards are reviewed, "
        "so this is not the system's accuracy."
    )
    vlm_calls: int
    vlm_skipped: int = Field(description="Boards `hybrid` passed without paying for the VLM.")
    cost_usd: float
    cost_per_board_usd: float | None
    avg_latency_ms: float | None

    @classmethod
    def of(cls, stats: Stats) -> Self:
        return cls.model_validate(stats)


class LineStats(StatsOut):
    product_line_id: str


class SummaryOut(BaseModel):
    total: StatsOut
    by_line: list[LineStats] = Field(description="Only lines with boards that match the filters.")


class DefectTypeCount(BaseModel):
    product_line_id: str
    defect_type: str
    boards: int
    share: float = Field(description="Share of the line's defects, from 0 to 1.")


class TrendPoint(StatsOut):
    start: date = Field(description="The day, or the Monday of the week.")


class TrendOut(BaseModel):
    granularity: Literal["day", "week"]
    timezone: str = Field(
        description="Days start at midnight here.", examples=["America/Mexico_City"]
    )
    points: list[TrendPoint] = Field(description="In order, with empty periods included.")
