import io
from functools import lru_cache
from typing import Annotated

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from PIL import Image, UnidentifiedImageError

from inspector import __version__
from inspector.anomaly import build_detector
from inspector.config import get_settings
from inspector.pipeline import InspectionPipeline
from inspector.schemas import InspectionReport, Mode
from inspector.thresholds import load_thresholds
from inspector.vlm import build_vlm

MAX_UPLOAD_BYTES = 10 * 1024 * 1024

app = FastAPI(
    title="VLM Defect Inspection",
    version=__version__,
    description="Upload a part image; get a structured defect report.",
)


@lru_cache
def get_pipeline() -> InspectionPipeline:
    settings = get_settings()
    return InspectionPipeline(
        build_detector(settings), build_vlm(settings), settings, load_thresholds(settings)
    )


@app.get("/health")
def health() -> dict:
    s = get_settings()
    return {
        "status": "ok",
        "version": __version__,
        "anomaly_backend": s.anomaly_backend,
        "vlm_backend": s.vlm_backend,
    }


@app.post("/inspect", response_model=InspectionReport)
async def inspect(
    image: Annotated[UploadFile, File()],
    category: Annotated[str, Form(examples=["pcb1"])],
    pipeline: Annotated[InspectionPipeline, Depends(get_pipeline)],
    mode: Annotated[Mode, Form()] = Mode.HYBRID,
) -> InspectionReport:
    data = await image.read()
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Image larger than 10 MB.")
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except UnidentifiedImageError as exc:
        raise HTTPException(415, "File is not a readable image.") from exc

    try:
        return pipeline.run(img.convert("RGB"), category, mode)
    except FileNotFoundError as exc:  # e.g. no trained model for this category
        raise HTTPException(404, str(exc)) from exc
