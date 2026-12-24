import uuid

from fastapi import APIRouter, HTTPException
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from inspector.api.deps import (
    Limit,
    LineFilter,
    Offset,
    SessionDep,
    SettingsDep,
    SourceFilter,
    VisitorDep,
    errors,
    visible,
)
from inspector.api.schemas import BatchDetail, BatchIn, BatchOut, BatchPage
from inspector.db.models import Batch, Inspection, InspectionStatus, ReviewDecision, Source
from inspector.schemas import Verdict
from inspector.services.errors import Conflict
from inspector.services.filters import InspectionFilters, is_failed, is_pending, is_processing
from inspector.services.inspections import get_batch, get_line
from inspector.services.visitors import count_batch

router = APIRouter(prefix="/batches", tags=["Batches"])


def _counts(session: Session, batch_ids: list[uuid.UUID]) -> dict[uuid.UUID, dict]:
    def count(condition):
        return func.coalesce(func.sum(case((condition, 1), else_=0)), 0)

    columns = {
        "received": func.count(Inspection.id),
        "processing": count(is_processing()),
        "completed": count(Inspection.status == InspectionStatus.COMPLETED),
        "failed": count(is_failed()),
        "ok": count(Inspection.verdict == Verdict.OK),
        "defect": count(Inspection.verdict == Verdict.DEFECT),
        "uncertain": count(Inspection.verdict == Verdict.UNCERTAIN),
        "pending_review": count(is_pending()),
        "cost_usd": func.coalesce(func.sum(Inspection.cost_usd), 0.0),
    }
    query = (
        select(Batch.id, *(column.label(name) for name, column in columns.items()))
        .outerjoin(Inspection, Inspection.batch_id == Batch.id)
        .outerjoin(ReviewDecision, ReviewDecision.inspection_id == Inspection.id)
        .where(Batch.id.in_(batch_ids))
        .group_by(Batch.id)
    )
    return {row[0]: dict(zip(columns, row[1:], strict=True)) for row in session.execute(query)}


@router.post("", status_code=201, summary="Create a batch", responses=errors(401, 404, 409, 429))
def create_batch(
    body: BatchIn, session: SessionDep, settings: SettingsDep, visitor: VisitorDep
) -> BatchOut:
    """Creates an empty batch. The client then sends the boards, one request each.

    1. Create the batch with the number of boards.
    2. Send each photo to `POST /inspections` with the `batch_id` and a `board_ref`. Two or three
       at a time is a good pace.
    3. Follow the progress with `GET /batches/{batch_id}`.
    4. Send every id in `failed_inspection_ids` to `POST /inspections/{inspection_id}/retry`.

    There is no background work: if the client stops, the batch waits. To continue, send the missing
    boards; the ones already done are not paid again.
    """
    if body.expected_boards > settings.batch_max_boards:
        raise HTTPException(422, f"A batch can have {settings.batch_max_boards} boards at most.")
    line = get_line(session, body.product_line_id)
    if not line.active:
        raise Conflict(f"Product line '{line.id}' is not active.")
    batch = Batch(**body.model_dump())
    if visitor is not None:
        count_batch(session, visitor, body.expected_boards, settings)
        batch.source = Source.VISITOR
    session.add(batch)
    session.commit()
    return BatchOut.of(batch, _counts(session, [batch.id])[batch.id])


@router.get("", summary="List batches", responses=errors(401))
def list_batches(
    session: SessionDep,
    visitor: VisitorDep,
    product_line_id: LineFilter = None,
    source: SourceFilter = None,
    limit: Limit = 50,
    offset: Offset = 0,
) -> BatchPage:
    """Newest first, with their progress."""
    source = visible(InspectionFilters(source=source), visitor).source
    conditions = []
    if product_line_id is not None:
        conditions.append(Batch.product_line_id == product_line_id)
    if source is not None:
        conditions.append(Batch.source == source)
    total = session.scalar(select(func.count()).select_from(Batch).where(*conditions))
    query = select(Batch).where(*conditions).order_by(Batch.created_at.desc(), Batch.id.desc())
    batches = session.scalars(query.limit(limit).offset(offset)).all()
    counts = _counts(session, [b.id for b in batches])
    return BatchPage(
        items=[BatchOut.of(b, counts[b.id]) for b in batches],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{batch_id}", summary="Get a batch and its progress", responses=errors(404))
def get_batch_detail(batch_id: uuid.UUID, session: SessionDep) -> BatchDetail:
    """For the boards themselves, use `GET /inspections?batch_id=`."""
    batch = get_batch(session, batch_id)
    failed = session.scalars(
        select(Inspection.id)
        .outerjoin(ReviewDecision, ReviewDecision.inspection_id == Inspection.id)
        .where(Inspection.batch_id == batch_id, is_failed(), ReviewDecision.verdict.is_(None))
        .order_by(Inspection.created_at)
    ).all()
    summary = BatchOut.of(batch, _counts(session, [batch_id])[batch_id])
    return BatchDetail(**summary.model_dump(), failed_inspection_ids=failed)
