"""SQL conditions shared by the history, the review queue, the batches and the metrics."""

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum

from sqlalchemy import ColumnElement, Select, and_, case, func, or_

from inspector.db.models import Inspection, InspectionStatus, ReviewDecision, Source, now
from inspector.schemas import Verdict

# A request that never finished (the server was stopped) counts as failed after this time. It is
# longer than the VLM client's own retries, so a slow inspection is not taken for a dead one.
STALE_AFTER = timedelta(minutes=10)


class ReviewStatus(StrEnum):
    NOT_REQUIRED = "not_required"  # passed by the system, nobody labeled it
    PENDING = "pending"  # waiting for an operator
    REVIEWED = "reviewed"


# These need an outer join with ReviewDecision. The operator's word wins over the system's.
FINAL_VERDICT = func.coalesce(ReviewDecision.verdict, Inspection.verdict)
FINAL_TYPE = case(
    (ReviewDecision.verdict.is_not(None), ReviewDecision.defect_type),
    else_=Inspection.defect_type,
)


def is_processing() -> ColumnElement[bool]:
    return and_(
        Inspection.status == InspectionStatus.PROCESSING,
        Inspection.started_at >= now() - STALE_AFTER,
    )


def is_failed() -> ColumnElement[bool]:
    return or_(
        Inspection.status == InspectionStatus.FAILED,
        and_(
            Inspection.status == InspectionStatus.PROCESSING,
            Inspection.started_at < now() - STALE_AFTER,
        ),
    )


def in_review() -> ColumnElement[bool]:
    """Boards the system sends to an operator, decided or not."""
    return and_(Inspection.needs_review.is_(True), ~is_processing())


def is_pending() -> ColumnElement[bool]:
    return and_(in_review(), ReviewDecision.verdict.is_(None))


def effective_status(inspection: Inspection) -> InspectionStatus:
    status = InspectionStatus(inspection.status)
    if status == InspectionStatus.PROCESSING and inspection.started_at < now() - STALE_AFTER:
        return InspectionStatus.FAILED
    return status


@dataclass(frozen=True)
class InspectionFilters:
    product_line_id: str | None = None
    batch_id: uuid.UUID | None = None
    status: InspectionStatus | None = None
    verdict: Verdict | None = None
    final_verdict: Verdict | None = None
    defect_type: str | None = None
    review_status: ReviewStatus | None = None
    source: Source | None = None
    created_from: datetime | None = None
    created_to: datetime | None = None

    def apply(self, query: Select) -> Select:
        """`query` must select from inspections; the join with the decisions is added here."""
        query = query.outerjoin(ReviewDecision, ReviewDecision.inspection_id == Inspection.id)
        conditions = []
        for column, value in (
            (Inspection.product_line_id, self.product_line_id),
            (Inspection.batch_id, self.batch_id),
            (Inspection.verdict, self.verdict),
            (FINAL_VERDICT, self.final_verdict),
            (FINAL_TYPE, self.defect_type),
            (Inspection.source, self.source),
        ):
            if value is not None:
                conditions.append(column == value)
        if self.created_from is not None:
            conditions.append(Inspection.created_at >= self.created_from)
        if self.created_to is not None:
            conditions.append(Inspection.created_at < self.created_to)
        match self.status:
            case InspectionStatus.PROCESSING:
                conditions.append(is_processing())
            case InspectionStatus.FAILED:
                conditions.append(is_failed())
            case InspectionStatus.COMPLETED:
                conditions.append(Inspection.status == InspectionStatus.COMPLETED)
        match self.review_status:
            case ReviewStatus.PENDING:
                conditions.append(is_pending())
            case ReviewStatus.REVIEWED:
                conditions.append(ReviewDecision.verdict.is_not(None))
            case ReviewStatus.NOT_REQUIRED:
                conditions += [
                    Inspection.needs_review.is_(False),
                    ReviewDecision.verdict.is_(None),
                ]
        return query.where(*conditions)
