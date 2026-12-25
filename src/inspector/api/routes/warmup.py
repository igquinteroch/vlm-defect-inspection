import asyncio
import time

from fastapi import APIRouter

from inspector.api.deps import InspectorDep
from inspector.api.schemas import WarmUpOut

router = APIRouter(tags=["System"])

MAX_WAIT_SECONDS = 240  # below the request timeout of Cloud Run (300 in ci.yml)


@router.post("/warmup", summary="Prepare the first inspection")
async def warm_up(inspector: InspectorDep) -> WarmUpOut:
    """Loads the models, if they are not loaded yet, and answers when they are ready. It inspects
    nothing, calls no external model and does not count towards the daily limit.

    An inspection does not need it: without it, the first one after a pause takes longer."""
    warmup = inspector.warmup
    warmup.start()
    deadline = time.monotonic() + MAX_WAIT_SECONDS
    while warmup.status == "loading" and time.monotonic() < deadline:
        await asyncio.sleep(0.2)  # on the event loop: waiting takes no thread from inspections
    return WarmUpOut(status=warmup.status, seconds=warmup.seconds)
