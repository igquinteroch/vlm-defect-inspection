from collections import Counter
from datetime import date, datetime, timedelta
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Query

from inspector.api.deps import (
    LineFilter,
    PeriodFilters,
    SessionDep,
    SettingsDep,
    SourceFilter,
    VisitorDep,
    errors,
    visible,
)
from inspector.api.schemas import (
    DefectTypeCount,
    LineStats,
    StatsOut,
    SummaryOut,
    TrendOut,
    TrendPoint,
)
from inspector.services import metrics
from inspector.services.filters import InspectionFilters

router = APIRouter(prefix="/metrics", tags=["Metrics"])


@router.get("/summary", summary="Totals and totals per line", responses=errors(401))
def get_summary(session: SessionDep, filters: PeriodFilters) -> SummaryOut:
    """Defect rate, share of boards sent to review, cost and agreement with the operators."""
    total, lines = metrics.summary(session, filters)
    return SummaryOut(
        total=StatsOut.of(total),
        by_line=[
            LineStats(product_line_id=line, **StatsOut.of(stats).model_dump())
            for line, stats in lines.items()
        ],
    )


@router.get("/defect-types", summary="Defects by type and line", responses=errors(401))
def get_defect_types(session: SessionDep, filters: PeriodFilters) -> list[DefectTypeCount]:
    """Boards whose final verdict is `defect`, by final type. The most frequent first."""
    rows = metrics.defect_types(session, filters)
    totals = Counter()
    for line, _, boards in rows:
        totals[line] += boards
    return [
        DefectTypeCount(product_line_id=line, defect_type=kind, boards=n, share=n / totals[line])
        for line, kind, n in rows
    ]


@router.get("/trend", summary="Metrics over time", responses=errors(401))
def get_trend(
    session: SessionDep,
    settings: SettingsDep,
    visitor: VisitorDep,
    granularity: Annotated[Literal["day", "week"], Query()] = "week",
    date_from: Annotated[
        date | None,
        Query(description="First day. By default, 12 weeks or 30 days before the last."),
    ] = None,
    date_to: Annotated[
        date | None, Query(description="Last day, included. By default, today.")
    ] = None,
    product_line_id: LineFilter = None,
    source: SourceFilter = None,
) -> TrendOut:
    """The same metrics per day or per week, in the plant's time zone. Weeks start on Monday and are
    always whole, so the first one can start before `date_from`. 120 points at most."""
    tz = ZoneInfo(settings.timezone)
    weekly = granularity == "week"
    last = date_to or datetime.now(tz).date()
    first = date_from or last - (timedelta(weeks=11) if weekly else timedelta(days=29))
    filters = visible(InspectionFilters(product_line_id=product_line_id, source=source), visitor)
    try:
        points = metrics.trend(session, filters, first, last, weekly, tz)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return TrendOut(
        granularity=granularity,
        timezone=settings.timezone,
        points=[
            TrendPoint(start=start, **StatsOut.of(stats).model_dump()) for start, stats in points
        ],
    )
