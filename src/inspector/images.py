"""Read uploaded photos and draw the heatmap that helps the operator."""

import io
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageOps

FORMATS = {"JPEG": (".jpg", "image/jpeg"), "PNG": (".png", "image/png")}
HEATMAP_MAX_SIDE = 1024
# A small file can hold a huge picture. In memory this many take 75 MB, before any processing.
MAX_PIXELS = 25_000_000
# Full red starts at anomalib's pixel threshold. Scaling every map to its own maximum painted good
# boards red all over (docs/decisions.md #25).
HEATMAP_MIN_SCALE = 0.5
HEATMAP_FLOOR = 0.4  # share of the scale below which nothing is drawn


class UnreadableImage(ValueError):
    pass


@dataclass(frozen=True)
class Photo:
    data: bytes  # as uploaded
    image: Image.Image  # RGB, upright
    extension: str
    content_type: str


def read_photo(data: bytes) -> Photo:
    try:
        image = Image.open(io.BytesIO(data), formats=list(FORMATS))
        extension, content_type = FORMATS[image.format]
        if image.width * image.height > MAX_PIXELS:
            raise UnreadableImage(f"The photo has more than {MAX_PIXELS // 10**6} megapixels.")
        # Browsers apply the EXIF rotation, so the analysis and the heatmap must too.
        upright = ImageOps.exif_transpose(image).convert("RGB")
    except UnreadableImage:
        raise
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise UnreadableImage("The file is not a readable JPEG or PNG image.") from exc
    return Photo(data, upright, extension, content_type)


def content_type_of(key: str) -> str:
    return next((mime for ext, mime in FORMATS.values() if key.endswith(ext)), "image/jpeg")


def render_heatmap(anomaly_map: np.ndarray) -> bytes:
    """Transparent PNG with the photo's proportions, to lay over it.

    Red is a strong anomaly, yellow a weak one, and a board where PatchCore sees nothing unusual
    stays almost clean. It shows where to look, not how serious the defect is.
    """
    level = anomaly_map / max(float(anomaly_map.max()), HEATMAP_MIN_SCALE)
    heat = np.clip((level - HEATMAP_FLOOR) / (1 - HEATMAP_FLOOR), 0, 1)
    rgba = np.zeros((*heat.shape, 4), dtype=np.uint8)
    rgba[..., 0] = 255
    rgba[..., 1] = (255 * (1 - heat)).astype(np.uint8)  # yellow -> red
    rgba[..., 3] = (200 * np.sqrt(heat)).astype(np.uint8)
    image = Image.fromarray(rgba, "RGBA")
    image.thumbnail((HEATMAP_MAX_SIDE, HEATMAP_MAX_SIDE))
    out = io.BytesIO()
    image.save(out, format="PNG", optimize=True)
    return out.getvalue()
