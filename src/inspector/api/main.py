import logging
import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import APIRouter, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from inspector import __version__
from inspector.api.deps import get_inspector
from inspector.api.routes import access, batches, inspections, metrics, product_lines, warmup
from inspector.api.schemas import PREFIX
from inspector.config import get_settings
from inspector.services.errors import Conflict, LimitReached, NotFound

DESCRIPTION = """
Visual inspection of printed circuit boards. Send a photo of a board and get a verdict with the
defect's type, location and severity.

**How a board flows**

1. `POST /api/v1/inspections` returns `ok`, `defect` or `uncertain`, or `status: "failed"`.
2. Everything except `ok` goes to the **review queue**. `POST /api/v1/inspections/{id}/heatmap`
   makes a heatmap that shows where to look.
3. An operator records what the board has. That decision becomes the board's final verdict.
4. History and metrics use the final verdict.

**Conventions**

- Dates are ISO 8601 in UTC. Date filters need a time zone; a `+` in a URL is written `%2B`.
- Rates and confidences go from 0 to 1. Costs are in US dollars, estimated at list prices.
- Errors have the form `{"detail": "..."}`. Validation errors (422) can bring a list in `detail`.
- `image_url`, `heatmap_url` and `url` are paths on this host.
- There are no user accounts in v1.
- **A public demo** (`INSPECTOR_PUBLIC_DEMO`) lets anybody read the demo boards and inspect a few
  boards a day. Everything else needs `Authorization: Bearer <administration token>`.
"""

TAGS = [
    {"name": "Inspections", "description": "Inspect boards, search the history and export it."},
    {"name": "Review", "description": "The operators' queue and their decisions."},
    {"name": "Batches", "description": "Group boards and follow their progress."},
    {"name": "Metrics", "description": "Numbers for the dashboard."},
    {"name": "Product lines", "description": "Mode, threshold, defect catalog and references."},
    {"name": "System", "description": "Service status."},
]

logger = logging.getLogger(__name__)


def _warm_up() -> None:
    try:
        get_inspector().warmup.start()
    except Exception:  # the API still answers, and the first inspection reports the error
        logger.exception("Could not start the warm-up")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    if get_settings().preload_on_start:
        # In a thread from the first line: building the inspector already imports libraries.
        threading.Thread(target=_warm_up, daemon=True).start()
    yield


app = FastAPI(
    lifespan=lifespan,
    title="VLM Defect Inspection",
    version=__version__,
    description=DESCRIPTION,
    openapi_tags=TAGS,
    license_info={"name": "MIT", "identifier": "MIT"},
    # Function names as operation ids: they become the method names of a generated client.
    generate_unique_id_function=lambda route: route.name,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(NotFound)
def _not_found(request: Request, exc: NotFound) -> JSONResponse:
    return JSONResponse({"detail": str(exc)}, 404)


@app.exception_handler(FileNotFoundError)
def _file_not_found(request: Request, exc: FileNotFoundError) -> JSONResponse:
    return JSONResponse({"detail": "The file is no longer in the image storage."}, 404)


@app.exception_handler(Conflict)
def _conflict(request: Request, exc: Conflict) -> JSONResponse:
    return JSONResponse({"detail": str(exc)}, 409)


@app.exception_handler(LimitReached)
def _limit_reached(request: Request, exc: LimitReached) -> JSONResponse:
    return JSONResponse({"detail": str(exc)}, 429)


class Health(BaseModel):
    status: Literal["ok"]
    version: str
    anomaly_backend: str
    vlm_backend: str


@app.get("/health", tags=["System"], summary="Service status")
def health() -> Health:
    """Answers without touching the database or the models."""
    s = get_settings()
    return Health(
        status="ok",
        version=__version__,
        anomaly_backend=s.anomaly_backend,
        vlm_backend=s.vlm_backend,
    )


api = APIRouter(prefix=PREFIX)
for router in (
    inspections.router,
    inspections.reviews,
    batches.router,
    metrics.router,
    product_lines.router,
    access.router,
    warmup.router,
):
    api.include_router(router)
app.include_router(api)
