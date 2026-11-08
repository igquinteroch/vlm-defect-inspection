"""Turn an anomaly heatmap into something a VLM can look at: a bbox, an outline and a crop."""

import numpy as np
from PIL import Image, ImageDraw

from inspector.schemas import BBox


def heatmap_to_bbox(anomaly_map: np.ndarray, threshold: float) -> BBox | None:
    """Bounding box around all pixels above threshold. None if nothing passes it."""
    ys, xs = np.where(anomaly_map >= threshold)
    if len(xs) == 0:
        return None
    return BBox(x0=int(xs.min()), y0=int(ys.min()), x1=int(xs.max()) + 1, y1=int(ys.max()) + 1)


def pad_bbox(bbox: BBox, padding: int, width: int, height: int) -> BBox:
    return BBox(
        x0=max(0, bbox.x0 - padding),
        y0=max(0, bbox.y0 - padding),
        x1=min(width, bbox.x1 + padding),
        y1=min(height, bbox.y1 + padding),
    )


def outline(image: Image.Image, bbox: BBox, width: int = 3) -> Image.Image:
    annotated = image.convert("RGB").copy()
    ImageDraw.Draw(annotated).rectangle(
        [bbox.x0, bbox.y0, bbox.x1 - 1, bbox.y1 - 1], outline=(255, 0, 0), width=width
    )
    return annotated


def crop(image: Image.Image, bbox: BBox, min_side: int = 224) -> Image.Image:
    """Crop the region and upscale small crops so the VLM gets enough pixels to reason on."""
    region = image.convert("RGB").crop((bbox.x0, bbox.y0, bbox.x1, bbox.y1))
    shortest = min(region.size)
    if 0 < shortest < min_side:
        scale = min_side / shortest
        region = region.resize(
            (round(region.width * scale), round(region.height * scale)),
            Image.Resampling.LANCZOS,
        )
    return region
