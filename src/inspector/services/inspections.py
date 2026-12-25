"""Inspect a board and store everything about it.

One request inspects one board, start to end: there is no background work (docs/decisions.md #23).
"""

import io
import logging
import threading
import uuid
from collections.abc import Callable
from functools import lru_cache

from PIL import Image
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from inspector.anomaly.base import AnomalyDetector
from inspector.config import Settings
from inspector.db.models import (
    Batch,
    Inspection,
    InspectionStatus,
    ProductLine,
    ReviewDecision,
    Source,
)
from inspector.db.models import now as utc_now
from inspector.images import Photo, read_photo, render_heatmap
from inspector.lines import LineConfig, with_other
from inspector.pipeline import Detection, InspectionPipeline
from inspector.schemas import InspectionReport, Mode, Verdict
from inspector.services.errors import Conflict, NotFound
from inspector.services.filters import effective_status, is_processing
from inspector.services.visitors import Visitor, count_inspection
from inspector.services.warmup import WarmUp
from inspector.storage import ImageStorage
from inspector.vlm.base import VLMClient

logger = logging.getLogger(__name__)

# Errors can name accounts, limits or addresses that a visitor of the public demo must not see.
VISITOR_ERROR = "The analysis service is not available right now. The demo data still works."


class BoardInspector:
    def __init__(
        self,
        settings: Settings,
        storage: ImageStorage,
        detector: AnomalyDetector,
        vlm_for: Callable[[str], VLMClient],
    ):
        self.settings = settings
        self.storage = storage
        self.detector = detector
        self.vlm_for = vlm_for
        # Keys are never reused, so a cached reference cannot be out of date.
        self._reference = lru_cache(maxsize=16)(self._load_reference)
        self.warmup = WarmUp(self._load_models)
        self._heatmaps = threading.Lock()

    # --- entry points ---------------------------------------------------------------------

    def submit(
        self,
        session: Session,
        photo: Photo,
        product_line_id: str,
        batch_id: uuid.UUID | None = None,
        board_ref: str | None = None,
        visitor: Visitor | None = None,
    ) -> tuple[Inspection, bool]:
        """Returns the inspection and whether it is new. A visitor's board counts towards the limits
        of the public demo each time it runs.

        Sending the same board of a batch again never pays twice: a finished one is returned as it
        is, and a failed one is tried again.
        """
        line = self._ready_line(session, product_line_id)
        if batch_id is not None:
            existing = self._existing_board(session, batch_id, line, board_ref)
            if existing is not None:
                if self.storage.get(existing.image_key) != photo.data:
                    raise Conflict(
                        f"Board '{board_ref}' is already in this batch with another photo. "
                        "Use a different board_ref."
                    )
                if existing.status == InspectionStatus.COMPLETED or existing.decision:
                    return existing, False
                return self._try_again(session, existing, line, photo.image, visitor), False

        inspection = Inspection(
            id=uuid.uuid4(), product_line_id=line.id, batch_id=batch_id, board_ref=board_ref
        )
        folder = "inspections"
        if visitor is not None:
            count_inspection(session, visitor, self.settings)
            inspection.source = Source.VISITOR
            folder = "visitors"  # the bucket deletes this folder's old files by itself
        inspection.image_key = f"{folder}/{inspection.id}/image{photo.extension}"
        for name, value in _claim(line).items():
            setattr(inspection, name, value)
        self.storage.put(inspection.image_key, photo.data, photo.content_type)
        session.add(inspection)
        try:
            session.commit()
        except IntegrityError as exc:  # the same board, sent twice at the same time
            session.rollback()
            self.storage.delete(inspection.image_key)
            raise Conflict(f"Board '{board_ref}' is already being inspected.") from exc
        self._process(session, inspection, line, photo.image)
        return inspection, True

    def retry(
        self, session: Session, inspection_id: uuid.UUID, visitor: Visitor | None = None
    ) -> Inspection:
        inspection = get_inspection(session, inspection_id)
        if inspection.status == InspectionStatus.COMPLETED:
            raise Conflict("This inspection already has a result.")
        if inspection.decision:
            raise Conflict("An operator already decided on this board.")
        line = self._ready_line(session, inspection.product_line_id)
        image = read_photo(self.storage.get(inspection.image_key)).image
        return self._try_again(session, inspection, line, image, visitor)

    # --- steps ----------------------------------------------------------------------------

    def _ready_line(self, session: Session, product_line_id: str) -> ProductLine:
        line = get_line(session, product_line_id)
        if not line.active:
            raise Conflict(f"Product line '{line.id}' is not active.")
        needs_references = line.mode == Mode.VLM_FEWSHOT and self.settings.vlm_backend != "mock"
        if needs_references and not line.references:
            raise Conflict(
                f"Product line '{line.id}' uses vlm_fewshot and has no reference images. "
                "Add at least one photo of a good board."
            )
        return line

    def _existing_board(
        self, session: Session, batch_id: uuid.UUID, line: ProductLine, board_ref: str | None
    ) -> Inspection | None:
        batch = get_batch(session, batch_id)
        if batch.product_line_id != line.id:
            raise Conflict(f"This batch belongs to product line '{batch.product_line_id}'.")
        existing = session.scalar(
            select(Inspection).where(
                Inspection.batch_id == batch_id, Inspection.board_ref == board_ref
            )
        )
        if existing is None:
            received = session.scalar(
                select(func.count()).select_from(Inspection).where(Inspection.batch_id == batch_id)
            )
            if received >= batch.expected_boards:
                raise Conflict(f"This batch already has its {batch.expected_boards} boards.")
        return existing

    def _try_again(
        self,
        session: Session,
        inspection: Inspection,
        line: ProductLine,
        image: Image.Image,
        visitor: Visitor | None,
    ) -> Inspection:
        # One UPDATE decides who runs it, so two retries at once cannot both pay for the VLM.
        claimed = session.execute(
            update(Inspection)
            .where(
                Inspection.id == inspection.id,
                Inspection.status != InspectionStatus.COMPLETED,
                ~is_processing(),
            )
            .values(**_claim(line))
            .execution_options(synchronize_session=False)
        )
        if claimed.rowcount == 0:
            session.rollback()
            raise Conflict("This board is being inspected right now.")
        if visitor is not None:
            count_inspection(session, visitor, self.settings)
        session.commit()
        session.refresh(inspection)
        self._process(session, inspection, line, image)
        return inspection

    def _process(
        self, session: Session, inspection: Inspection, line: ProductLine, image: Image.Image
    ) -> None:
        """Never raises for a failed inspection: the board goes to the review queue instead."""
        config = self._config(line)
        # The database connection went back to the pool with the last commit: the VLM is slow.
        session.commit()
        detection = None
        try:
            pipeline = InspectionPipeline(
                self.detector, self.vlm_for(inspection.vlm_model), self.settings
            )
            mode = Mode(inspection.mode)
            if mode == Mode.HYBRID:
                detection = pipeline.detect(image, config.id, keep_map=True)
            report = pipeline.run(image, config.id, mode, detection, config)
        except Exception as exc:
            logger.exception("Inspection %s failed", inspection.id)
            inspection.status = InspectionStatus.FAILED
            inspection.error = f"{type(exc).__name__}: {exc}"[:500]
            if inspection.source == Source.VISITOR:  # the details are in the log
                inspection.error = VISITOR_ERROR
        else:
            _apply(inspection, report)
        session.commit()
        # Only `hybrid` already has the anomaly map here. The other modes answer with the verdict,
        # and the heatmap has its own request (docs/decisions.md #38).
        if detection is not None and inspection.needs_review:
            try:
                self._save_heatmap(inspection, detection)
                session.commit()
            except Exception:  # it can be asked for again, and the verdict does not depend on it
                session.rollback()
                logger.exception("No heatmap for inspection %s", inspection.id)

    def make_heatmap(self, session: Session, inspection_id: uuid.UUID) -> Inspection:
        """Make the heatmap of a board in review, unless it already has one."""
        inspection = get_inspection(session, inspection_id)
        if inspection.heatmap_key:
            return inspection
        if effective_status(inspection) == InspectionStatus.PROCESSING:
            raise Conflict("This board is being inspected right now.")
        if not inspection.needs_review:
            raise Conflict("Only boards sent to review get a heatmap.")
        with self._heatmaps:  # one at a time: a second request finds it done
            session.refresh(inspection)
            if inspection.heatmap_key:
                return inspection
            line_id, image_key = inspection.product_line_id, inspection.image_key
            session.commit()  # gives the connection back: loading the model can take a minute
            image = read_photo(self.storage.get(image_key)).image
            pipeline = InspectionPipeline(self.detector, None, self.settings)
            self._save_heatmap(inspection, pipeline.detect(image, line_id, keep_map=True))
            session.commit()
        return inspection

    def _load_models(self) -> None:
        self.vlm_for(self.settings.vlm_model)  # imports its client; calls nothing
        self.detector.preload_all()

    def _save_heatmap(self, inspection: Inspection, detection: Detection) -> None:
        key = f"{inspection.image_key.rsplit('/', 1)[0]}/heatmap.png"
        self.storage.put(key, render_heatmap(detection.anomaly_map), "image/png")
        inspection.heatmap_key = key
        inspection.anomaly_score = detection.score
        inspection.bbox = detection.bbox.model_dump() if detection.bbox else None

    def _config(self, line: ProductLine) -> LineConfig:
        keys = [reference.image_key for reference in line.references]
        return LineConfig(
            id=line.id,
            threshold=line.anomaly_threshold,
            defect_types=with_other({t.id: t.description for t in line.defect_types}),
            good_board=line.good_board,
            load_references=lambda: [self._reference(key) for key in keys],
        )

    def _load_reference(self, key: str) -> Image.Image:
        return Image.open(io.BytesIO(self.storage.get(key))).convert("RGB")


def _claim(line: ProductLine) -> dict:
    """Values of an inspection that is about to run. Until it ends well, a person must see it."""
    return {
        "status": InspectionStatus.PROCESSING,
        "started_at": utc_now(),
        "error": None,
        "needs_review": True,
        "mode": line.mode,
        "vlm_model": line.vlm_model,
        "anomaly_threshold": line.anomaly_threshold,
    }


def _apply(inspection: Inspection, report: InspectionReport) -> None:
    inspection.status = InspectionStatus.COMPLETED
    inspection.verdict = report.verdict
    inspection.needs_review = report.verdict != Verdict.OK
    inspection.defect_type = report.defect_type
    inspection.location = report.location
    inspection.severity = report.severity
    inspection.description = report.description
    inspection.vlm_confidence = report.vlm_confidence
    inspection.anomaly_score = report.anomaly_score
    inspection.bbox = report.bbox.model_dump() if report.bbox else None
    inspection.vlm_called = report.vlm_called
    inspection.cost_usd = report.cost_usd
    inspection.latency_ms = report.latency_ms
    if usage := report.vlm_usage:
        inspection.vlm_model = usage.model
        inspection.input_tokens = usage.input_tokens
        inspection.output_tokens = usage.output_tokens
        inspection.cache_read_tokens = usage.cache_read_tokens
        inspection.cache_write_tokens = usage.cache_write_tokens


# --- lookups and review -------------------------------------------------------------------


def get_line(session: Session, product_line_id: str) -> ProductLine:
    line = session.get(ProductLine, product_line_id)
    if line is None:
        raise NotFound(f"Product line '{product_line_id}' does not exist.")
    return line


def get_batch(session: Session, batch_id: uuid.UUID) -> Batch:
    batch = session.get(Batch, batch_id)
    if batch is None:
        raise NotFound(f"Batch '{batch_id}' does not exist.")
    return batch


def get_inspection(session: Session, inspection_id: uuid.UUID) -> Inspection:
    inspection = session.get(Inspection, inspection_id)
    if inspection is None:
        raise NotFound(f"Inspection '{inspection_id}' does not exist.")
    return inspection


def add_review(
    session: Session,
    inspection_id: uuid.UUID,
    verdict: str,
    defect_type: str | None,
    operator: str,
    comment: str | None,
) -> Inspection:
    """Store what the operator saw. One decision per board."""
    inspection = get_inspection(session, inspection_id)
    if session.scalar(select(is_processing()).where(Inspection.id == inspection_id)):
        raise Conflict("This board is still being inspected.")
    if defect_type is not None:
        line = get_line(session, inspection.product_line_id)
        allowed = with_other({t.id: t.description for t in line.defect_types})
        # The type the system reported stays valid even if the catalog changed since.
        if defect_type not in {*allowed, inspection.defect_type}:
            raise ValueError(
                f"Unknown defect type '{defect_type}'. Use one of: {', '.join(allowed)}"
            )
    session.add(
        ReviewDecision(
            inspection_id=inspection_id,
            verdict=verdict,
            defect_type=defect_type,
            operator=operator,
            comment=comment,
        )
    )
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise Conflict("This board already has a decision.") from exc
    session.refresh(inspection)
    return inspection
