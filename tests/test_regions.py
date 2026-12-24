import numpy as np
from PIL import Image

from inspector import regions
from inspector.schemas import BBox


def test_bbox_from_heatmap():
    amap = np.zeros((100, 100), dtype=np.float32)
    amap[20:30, 40:60] = 1.0
    assert regions.heatmap_to_bbox(amap, 0.5) == BBox(x0=40, y0=20, x1=60, y1=30)


def test_bbox_is_relative_to_the_peak():
    amap = np.full((100, 100), 0.05, dtype=np.float32)
    amap[20:30, 40:60] = 0.3  # far below any absolute threshold of 0.5
    assert regions.heatmap_to_bbox(amap, 0.7) == BBox(x0=40, y0=20, x1=60, y1=30)


def test_bbox_none_when_the_map_is_empty():
    assert regions.heatmap_to_bbox(np.zeros((10, 10)), 0.5) is None


def test_pad_bbox_clamps_to_image():
    padded = regions.pad_bbox(BBox(x0=2, y0=2, x1=98, y1=98), 10, 100, 100)
    assert padded == BBox(x0=0, y0=0, x1=100, y1=100)


def test_crop_upscales_small_regions():
    img = Image.new("RGB", (200, 200))
    out = regions.crop(img, BBox(x0=0, y0=0, x1=20, y1=40), min_side=224)
    assert min(out.size) == 224
