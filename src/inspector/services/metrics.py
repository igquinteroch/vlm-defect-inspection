"""Dashboard numbers, computed in SQL. The same definitions apply in total, per line and in time."""

from dataclasses import dataclass, replace
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import case, func, literal, select
from sqlalchemy.orm import Session

from inspector.db.models import Inspection, InspectionStatus, ReviewDecision
from inspector.schemas import Verdict
from inspector.services.filters import (
    FINAL_TYPE,
    FINAL_VERDICT,
    InspectionFilters,
    in_review,
    is_failed,
    is_pending,
    is_processing,
)

MAX_BUCKETS = 120


@dataclass(frozen=True)
class Stats:
    boards: int = 0
    failed: int = 0
    defects: int = 0
    sent_to_review: int = 0
    pending_review: int = 0
    reviewed: int = 0
    confirmed_defects: int = 0
    false_alarms: int = 0
    missed_defects: int = 0
    operator_defects: int = 0
    comparable: int = 0  # reviewed, and the system had said "ok" or "defect"
    agreements: int = 0
    vlm_calls: int = 0
    cost_usd: float = 0.0
    avg_latency_ms: float | None = None

    @property
    def defect_rate(self) -> float | None:
        return _ratio(self.defects, self.boards)

    @property
    def confirmed_defect_rate(self) -> float | None:
        return _ratio(self.operator_defects, self.boards)

    @property
    def review_rate(self) -> float | None:
        return _ratio(self.sent_to_review, self.boards)

    @property
    def agreement_rate(self) -> float | None:
        return _ratio(self.agreements, self.comparable)

    @property
    def flags_reviewed(self) -> int:
        return self.confirmed_defects + self.false_alarms

    @property
    def flags_confirmed_rate(self) -> float | None:
        return _ratio(self.confirmed_defects, self.flags_reviewed)

    @property
    def vlm_skipped(self) -> int:
        return self.boards - self.failed - self.vlm_calls

    @property
    def cost_per_board_usd(self) -> float | None:
        return _ratio(self.cost_usd, self.boards)


def _ratio(part: float, whole: float) -> float | None:
    return part / whole if whole else None


def _count(condition):
    return func.coalesce(func.sum(case((condition, 1), else_=0)), 0)


def _stats_columns() -> list:
    system, operator = Inspection.verdict, ReviewDecision.verdict
    completed = Inspection.status == InspectionStatus.COMPLETED
    return [
        func.count().label("boards"),
        _count(is_failed()).label("failed"),
        _count(FINAL_VERDICT == Verdict.DEFECT).label("defects"),
        _count(in_review()).label("sent_to_review"),
        _count(is_pending()).label("pending_review"),
        _count(operator.is_not(None)).label("reviewed"),
        _count((system == Verdict.DEFECT) & (operator == Verdict.DEFECT)).label(
            "confirmed_defects"
        ),
        _count((system == Verdict.DEFECT) & (operator == Verdict.OK)).label("false_alarms"),
        _count((system == Verdict.OK) & (operator == Verdict.DEFECT)).label("missed_defects"),
        _count(operator == Verdict.DEFECT).label("operator_defects"),
        _count(operator.is_not(None) & (system != Verdict.UNCERTAIN)).label("comparable"),
        _count(system == operator).label("agreements"),
        _count(completed & Inspection.vlm_called.is_(True)).label("vlm_calls"),
        func.coalesce(func.sum(Inspection.cost_usd), 0.0).label("cost_usd"),
        func.avg(Inspection.latency_ms).label("avg_latency_ms"),
    ]


def _grouped(session: Session, filters: InspectionFilters, group) -> dict:
    query = filters.apply(select(group.label("bucket"), *_stats_columns()).select_from(Inspection))
    rows = session.execute(query.where(~is_processing()).group_by("bucket").order_by("bucket"))
    return {row.bucket: Stats(*row[1:]) for row in rows}


def summary(session: Session, filters: InspectionFilters) -> tuple[Stats, dict[str, Stats]]:
    query = filters.apply(select(*_stats_columns()).select_from(Inspection))
    total = Stats(*session.execute(query.where(~is_processing())).one())
    return total, _grouped(session, filters, Inspection.product_line_id)


def defect_types(session: Session, filters: InspectionFilters) -> list[tuple[str, str, int]]:
    """(product line, defect type, boards), the most frequent first."""
    boards = func.count().label("boards")
    query = filters.apply(
        select(
            Inspection.product_line_id, func.coalesce(FINAL_TYPE, "other").label("type"), boards
        ).select_from(Inspection)
    )
    query = query.where(~is_processing(), FINAL_VERDICT == Verdict.DEFECT)
    query = query.group_by(Inspection.product_line_id, "type")
    query = query.order_by(boards.desc(), Inspection.product_line_id, "type")
    return [tuple(row) for row in session.execute(query)]


def trend(
    session: Session,
    filters: InspectionFilters,
    first: date,
    last: date,
    weekly: bool,
    tz: ZoneInfo,
) -> list[tuple[date, Stats]]:
    """One entry per day or whole week (from Monday) in the plant's time zone, empty ones too."""
    step = timedelta(days=7 if weekly else 1)
    start = first - timedelta(days=first.weekday()) if weekly else first
    starts = []
    while start <= last:
        starts.append(start)
        start += step
        if len(starts) > MAX_BUCKETS:
            raise ValueError(f"The period has more than {MAX_BUCKETS} points. Use a shorter one.")
    if not starts:
        raise ValueError("The period ends before it starts.")

    def midnight(day: date) -> datetime:
        return datetime.combine(day, time(), tz)

    # Bucket limits are computed here because SQLite has no time zones.
    ends = [midnight(day + step) for day in starts]
    bucket = (
        case(
            *((Inspection.created_at < end, i) for i, end in enumerate(ends[:-1])),
            else_=len(ends) - 1,
        )
        if len(ends) > 1
        else literal(0)
    )
    period = replace(filters, created_from=midnight(starts[0]), created_to=ends[-1])
    found = _grouped(session, period, bucket)
    return [(day, found.get(i, Stats())) for i, day in enumerate(starts)]
