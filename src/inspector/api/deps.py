from collections.abc import Iterator
from functools import cache, lru_cache
from typing import Annotated

from fastapi import Depends, Query
from pydantic import AwareDatetime
from sqlalchemy.orm import Session, sessionmaker

from inspector.anomaly import build_detector
from inspector.api.schemas import ErrorOut
from inspector.config import Settings, get_settings
from inspector.db.models import Source
from inspector.db.session import get_sessions
from inspector.services.filters import InspectionFilters
from inspector.services.inspections import BoardInspector
from inspector.storage import ImageStorage, build_storage
from inspector.vlm import build_vlm


@lru_cache
def _inspector() -> BoardInspector:
    settings = get_settings()
    return BoardInspector(
        settings,
        build_storage(settings),
        build_detector(settings),
        cache(lambda model: build_vlm(settings, model)),
    )


async def get_inspector() -> BoardInspector:
    """Async so that it runs on the event loop: two first requests cannot build two detectors."""
    return _inspector()


def get_storage(inspector: Annotated[BoardInspector, Depends(get_inspector)]) -> ImageStorage:
    return inspector.storage


def get_session(
    sessions: Annotated[sessionmaker[Session], Depends(get_sessions)],
) -> Iterator[Session]:
    with sessions() as session:
        yield session


SessionDep = Annotated[Session, Depends(get_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]
InspectorDep = Annotated[BoardInspector, Depends(get_inspector)]
StorageDep = Annotated[ImageStorage, Depends(get_storage)]

Limit = Annotated[int, Query(ge=1, le=200, description="Page size.")]
Offset = Annotated[int, Query(ge=0, description="Items to skip.")]
LineFilter = Annotated[str | None, Query(description="Only this product line.", examples=["pcb1"])]
SourceFilter = Annotated[
    Source | None, Query(description="Only live inspections or only demo data.")
]


def period_filters(
    product_line_id: LineFilter = None,
    source: SourceFilter = None,
    created_from: Annotated[
        AwareDatetime | None,
        Query(description="From this moment, included. ISO 8601 with time zone."),
    ] = None,
    created_to: Annotated[
        AwareDatetime | None, Query(description="Up to this moment, not included.")
    ] = None,
) -> InspectionFilters:
    return InspectionFilters(
        product_line_id=product_line_id,
        source=source,
        created_from=created_from,
        created_to=created_to,
    )


PeriodFilters = Annotated[InspectionFilters, Depends(period_filters)]

_DESCRIPTIONS = {
    404: "It does not exist.",
    409: "Not possible in the current state. `detail` says why.",
    413: "The image is larger than 10 MB.",
    415: "The file is not a readable JPEG or PNG image.",
}


def errors(*codes: int) -> dict:
    return {code: {"model": ErrorOut, "description": _DESCRIPTIONS[code]} for code in codes}


def file_response(*content_types: str) -> dict:
    return {200: {"content": {t: {} for t in content_types}, "description": "The file."}}
