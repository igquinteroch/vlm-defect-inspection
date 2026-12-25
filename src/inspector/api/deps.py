import secrets
import threading
from collections.abc import Iterator
from dataclasses import replace
from functools import cache, lru_cache
from typing import Annotated

from fastapi import Depends, HTTPException, Query, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import AwareDatetime
from sqlalchemy.orm import Session, sessionmaker

from inspector.anomaly import build_detector
from inspector.api.schemas import ErrorOut
from inspector.config import Settings, get_settings
from inspector.db.models import Source
from inspector.db.session import get_sessions
from inspector.services.filters import InspectionFilters
from inspector.services.inspections import BoardInspector
from inspector.services.visitors import Visitor, identify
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


_building = threading.Lock()


def get_inspector() -> BoardInspector:
    """One for the process: the lock keeps the warm-up and a first request from building two."""
    with _building:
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

_bearer = HTTPBearer(
    auto_error=False,
    description="The administration token. Only a public demo asks for it (INSPECTOR_PUBLIC_DEMO).",
)


def get_visitor(
    request: Request,
    settings: SettingsDep,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> Visitor | None:
    """The visitor of a public demo, or None for somebody who can do everything."""
    if not settings.public_demo:
        return None
    if credentials is not None:
        token = settings.admin_token.get_secret_value()
        if secrets.compare_digest(credentials.credentials.encode(), token.encode()):
            return None
        raise _unauthorized("The administration token is not correct.")
    return identify(_address(request, settings.trusted_proxies), settings)


def _address(request: Request, trusted_proxies: int) -> str:
    """The caller's address. Only the last entries of the header come from our own proxies: the
    caller can write anything before them."""
    entries = ",".join(request.headers.getlist("x-forwarded-for")).split(",")
    if 0 < trusted_proxies <= len(entries) and entries[-trusted_proxies].strip():
        return entries[-trusted_proxies].strip()
    return request.client.host if request.client else "unknown"


def _unauthorized(message: str) -> HTTPException:
    return HTTPException(401, message, headers={"WWW-Authenticate": "Bearer"})


VisitorDep = Annotated[Visitor | None, Depends(get_visitor)]


def require_admin(visitor: VisitorDep) -> None:
    if visitor is not None:
        raise _unauthorized("This needs the administration token.")


AdminOnly = Depends(require_admin)


def visible(filters: InspectionFilters, visitor: Visitor | None) -> InspectionFilters:
    """Visitors read only the demo boards: what other people upload is not published."""
    if visitor is None:
        return filters
    if filters.source not in (None, Source.DEMO):
        raise _unauthorized("Without the administration token, only demo boards can be listed.")
    return replace(filters, source=Source.DEMO)


Limit = Annotated[int, Query(ge=1, le=200, description="Page size.")]
Offset = Annotated[int, Query(ge=0, description="Items to skip.")]
LineFilter = Annotated[str | None, Query(description="Only this product line.", examples=["pcb1"])]
SourceFilter = Annotated[Source | None, Query(description="Only boards that came from here.")]


def period_filters(
    visitor: VisitorDep,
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
    filters = InspectionFilters(
        product_line_id=product_line_id,
        source=source,
        created_from=created_from,
        created_to=created_to,
    )
    return visible(filters, visitor)


PeriodFilters = Annotated[InspectionFilters, Depends(period_filters)]

_DESCRIPTIONS = {
    401: "A public demo needs the administration token for this.",
    404: "It does not exist.",
    409: "Not possible in the current state. `detail` says why.",
    413: "The image is larger than 10 MB.",
    415: "The file is not a readable JPEG or PNG image, or it has more than 25 megapixels.",
    503: "The heatmap could not be made. The verdict stays the same.",
    429: "Public demo only: no live inspections left today.",
}


def errors(*codes: int) -> dict:
    return {code: {"model": ErrorOut, "description": _DESCRIPTIONS[code]} for code in codes}


def file_response(*content_types: str) -> dict:
    return {200: {"content": {t: {} for t in content_types}, "description": "The file."}}
