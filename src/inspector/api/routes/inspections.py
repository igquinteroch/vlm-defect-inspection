import csv
import io
import logging
import uuid
from collections.abc import Iterator
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload, sessionmaker

from inspector.api.deps import (
    AdminOnly,
    InspectorDep,
    Limit,
    LineFilter,
    Offset,
    PeriodFilters,
    SessionDep,
    StorageDep,
    VisitorDep,
    errors,
    file_response,
    visible,
)
from inspector.api.schemas import InspectionOut, InspectionPage, ReviewIn
from inspector.api.uploads import read_upload
from inspector.db.models import Inspection, InspectionStatus
from inspector.db.session import get_sessions
from inspector.images import content_type_of
from inspector.schemas import Verdict
from inspector.services.errors import Conflict, NotFound
from inspector.services.filters import InspectionFilters, ReviewStatus
from inspector.services.inspections import add_review, get_inspection
from inspector.services.visitors import delete_expired

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/inspections", tags=["Inspections"])
reviews = APIRouter(tags=["Review"])


def history_filters(
    period: PeriodFilters,
    batch_id: Annotated[uuid.UUID | None, Query(description="Only this batch.")] = None,
    status: Annotated[InspectionStatus | None, Query()] = None,
    verdict: Annotated[Verdict | None, Query(description="The system's verdict.")] = None,
    final_verdict: Annotated[
        Verdict | None, Query(description="The operator's verdict, or the system's without one.")
    ] = None,
    defect_type: Annotated[
        str | None, Query(description="Final defect type.", examples=["melt"])
    ] = None,
    review_status: Annotated[ReviewStatus | None, Query()] = None,
) -> InspectionFilters:
    return InspectionFilters(
        product_line_id=period.product_line_id,
        source=period.source,
        created_from=period.created_from,
        created_to=period.created_to,
        batch_id=batch_id,
        status=status,
        verdict=verdict,
        final_verdict=final_verdict,
        defect_type=defect_type,
        review_status=review_status,
    )


HistoryFilters = Annotated[InspectionFilters, Depends(history_filters)]


def _page(
    session: Session, filters: InspectionFilters, limit: int, offset: int, oldest_first: bool
) -> InspectionPage:
    total = session.scalar(filters.apply(select(func.count()).select_from(Inspection)))
    order = (Inspection.created_at, Inspection.id)
    if not oldest_first:
        order = tuple(column.desc() for column in order)
    query = filters.apply(select(Inspection)).options(joinedload(Inspection.decision))
    rows = session.scalars(query.order_by(*order).limit(limit).offset(offset))
    return InspectionPage(
        items=[InspectionOut.of(i) for i in rows], total=total, limit=limit, offset=offset
    )


@router.post(
    "",
    status_code=201,
    summary="Inspect a board",
    responses={200: {"model": InspectionOut, "description": "This board was already in the batch."}}
    | errors(401, 404, 409, 413, 415, 429),
)
def create_inspection(
    image: Annotated[UploadFile, File(description="JPEG or PNG photo of one board, up to 10 MB.")],
    product_line_id: Annotated[str, Form(examples=["pcb1"])],
    session: SessionDep,
    inspector: InspectorDep,
    visitor: VisitorDep,
    response: Response,
    batch_id: Annotated[uuid.UUID | None, Form(description="Batch the board belongs to.")] = None,
    board_ref: Annotated[
        str | None,
        Form(
            max_length=200,
            description="Serial number or file name. Required in a batch, and unique within it.",
        ),
    ] = None,
) -> InspectionOut:
    """Runs the inspection and answers with the result, usually in a few seconds.

    The mode, threshold, catalog and references come from the product line.

    - **The system can fail and still answer 201**, with `status: "failed"` and no verdict. The
      board goes to the review queue, so it is never passed silently.
    - **In a batch, sending the same board again is safe.** A finished board comes back as it is
      with 200 and no new cost; a failed one is tried again. The same `board_ref` with a different
      photo is a 409.
    - `defect`, `uncertain` and failed boards go to the review queue. In `hybrid` they already
      have a heatmap. In `vlm_fewshot` the verdict does not wait for it: `heatmap_status` is
      `pending` until `POST /inspections/{id}/heatmap`.
    - **In a public demo, without the token**, each board counts towards the daily limits (429). It
      is not listed anywhere: keep the `id`, which is the only way to read it. The photo and the
      result are deleted after `visitor_retention_days` (see `GET /access`).
    """
    board_ref = (board_ref or "").strip() or None
    if batch_id is not None and board_ref is None:
        raise HTTPException(422, "board_ref is required when the board belongs to a batch.")
    if visitor is not None:
        delete_expired(session, inspector.storage, inspector.settings)
    inspection, created = inspector.submit(
        session, read_upload(image), product_line_id, batch_id, board_ref, visitor
    )
    if not created:
        response.status_code = 200
    return InspectionOut.of(inspection)


@router.get("", summary="Search the history", responses=errors(401))
def list_inspections(
    session: SessionDep, filters: HistoryFilters, limit: Limit = 50, offset: Offset = 0
) -> InspectionPage:
    """Newest first. Filters combine with AND. A public demo lists only demo boards without the
    token, here and in the review queue, the metrics and the CSV."""
    return _page(session, filters, limit, offset, oldest_first=False)


CSV_COLUMNS = (
    "id created_at product_line_id batch_id board_ref source status error mode vlm_model verdict "
    "defect_type severity location description vlm_confidence anomaly_score anomaly_threshold "
    "review_status operator_verdict operator_defect_type operator operator_comment reviewed_at "
    "final_verdict final_defect_type vlm_called input_tokens output_tokens cache_read_tokens "
    "cache_write_tokens cost_usd latency_ms"
).split()


def _csv_row(i: InspectionOut) -> list:
    values = i.model_dump(mode="json") | i.usage.model_dump()
    if i.review:
        values |= {
            "operator_verdict": i.review.verdict,
            "operator_defect_type": i.review.defect_type,
            "operator": i.review.operator,
            "operator_comment": i.review.comment,
            "reviewed_at": i.review.created_at.isoformat(),
        }
    return [_safe_cell(values.get(column)) for column in CSV_COLUMNS]


def _safe_cell(value):
    """Spreadsheets run text that starts like a formula; a quote in front stops that."""
    if isinstance(value, str) and value.startswith(("=", "+", "-", "@", "\t", "\r")):
        return f"'{value}"
    return value


@router.get(
    "/export.csv",
    summary="Export the history as CSV",
    response_class=StreamingResponse,
    responses=file_response("text/csv") | errors(401),
)
def export_inspections(
    filters: HistoryFilters,
    sessions: Annotated[sessionmaker[Session], Depends(get_sessions)],
) -> StreamingResponse:
    """Same filters as the history, without pages. UTF-8 with BOM, so Excel shows accents."""

    def lines() -> Iterator[str]:
        buffer = io.StringIO()
        writer = csv.writer(buffer)
        buffer.write("\ufeff")
        writer.writerow(CSV_COLUMNS)
        query = filters.apply(select(Inspection)).options(joinedload(Inspection.decision))
        query = query.order_by(Inspection.created_at.desc(), Inspection.id.desc())
        with sessions() as session:
            for inspection in session.scalars(query.execution_options(yield_per=500)):
                writer.writerow(_csv_row(InspectionOut.of(inspection)))
                yield buffer.getvalue()
                buffer.seek(0)
                buffer.truncate()
        yield buffer.getvalue()

    return StreamingResponse(
        lines(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="inspections.csv"'},
    )


@router.get("/{inspection_id}", summary="Get an inspection", responses=errors(404))
def get_inspection_detail(inspection_id: uuid.UUID, session: SessionDep) -> InspectionOut:
    """The full report, with the operator's decision if there is one."""
    return InspectionOut.of(get_inspection(session, inspection_id))


@router.get(
    "/{inspection_id}/image",
    summary="Download the photo",
    response_class=Response,
    responses=file_response("image/jpeg", "image/png") | errors(404),
)
def get_inspection_image(
    inspection_id: uuid.UUID, session: SessionDep, storage: StorageDep
) -> Response:
    """The photo as it was uploaded."""
    key = get_inspection(session, inspection_id).image_key
    return Response(
        storage.get(key),
        media_type=content_type_of(key),
        headers={"Cache-Control": "private, max-age=86400"},
    )


@router.get(
    "/{inspection_id}/heatmap",
    summary="Download the heatmap",
    response_class=Response,
    responses=file_response("image/png") | errors(404),
)
def get_inspection_heatmap(
    inspection_id: uuid.UUID, session: SessionDep, storage: StorageDep
) -> Response:
    """Transparent PNG with the photo's proportions. Scale it to the photo and lay it on top.

    A visual aid for the operator: red is a strong anomaly and yellow a weak one. An almost empty
    heatmap means PatchCore found nothing unusual, even if the VLM did. 404 while
    `heatmap_status` is not `ready`.
    """
    key = get_inspection(session, inspection_id).heatmap_key
    if key is None:
        raise NotFound("This inspection has no heatmap.")
    return Response(storage.get(key), media_type="image/png")


@router.post(
    "/{inspection_id}/heatmap",
    summary="Make the heatmap",
    responses=errors(404, 409, 503),
)
def make_inspection_heatmap(
    inspection_id: uuid.UUID, session: SessionDep, inspector: InspectorDep
) -> InspectionOut:
    """Runs PatchCore on the stored photo and answers with the inspection when the heatmap is ready:
    about a second, or more than a minute if the service has just started.

    It never changes the verdict, calls no external model and does not count towards the daily
    limit. Asking again returns the one that exists. 409 for boards that did not go to review.
    """
    try:
        return InspectionOut.of(inspector.make_heatmap(session, inspection_id))
    except (Conflict, NotFound):
        raise
    except Exception as exc:
        logger.exception("No heatmap for inspection %s", inspection_id)
        raise HTTPException(503, "The heatmap could not be made.") from exc


@router.post(
    "/{inspection_id}/retry",
    summary="Retry a failed inspection",
    responses=errors(401, 404, 409, 429),
)
def retry_inspection(
    inspection_id: uuid.UUID, session: SessionDep, inspector: InspectorDep, visitor: VisitorDep
) -> InspectionOut:
    """Uses the stored photo and the line's current configuration.

    409 if the inspection has a result, is running, or an operator already decided.
    """
    return InspectionOut.of(inspector.retry(session, inspection_id, visitor))


@reviews.get("/reviews/pending", summary="List boards waiting for review", responses=errors(401))
def list_pending_reviews(
    session: SessionDep,
    visitor: VisitorDep,
    product_line_id: LineFilter = None,
    limit: Limit = 50,
    offset: Offset = 0,
) -> InspectionPage:
    """Oldest first: `defect`, `uncertain` and failed boards without an operator decision."""
    filters = InspectionFilters(product_line_id=product_line_id, review_status=ReviewStatus.PENDING)
    return _page(session, visible(filters, visitor), limit, offset, oldest_first=True)


@reviews.post(
    "/inspections/{inspection_id}/review",
    status_code=201,
    summary="Record the operator's decision",
    responses=errors(401, 404, 409),
    dependencies=[AdminOnly],
)
def review_inspection(
    inspection_id: uuid.UUID, review: ReviewIn, session: SessionDep
) -> InspectionOut:
    """The operator says what the board has, not whether the system was right. That works the same
    for `defect`, `uncertain` and failed boards, and leaves a label that can be reused.

    Boards the system passed also accept a decision, for when somebody finds a defect in one. Each
    board has one decision; a second one is a 409.
    """
    try:
        inspection = add_review(session, inspection_id, **review.model_dump())
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return InspectionOut.of(inspection)
