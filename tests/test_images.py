import io

import numpy as np
import pytest
from PIL import Image

from inspector.images import UnreadableImage, read_photo, render_heatmap


def rendered(anomaly_map) -> np.ndarray:
    return np.asarray(Image.open(io.BytesIO(render_heatmap(anomaly_map.astype(np.float32)))))


def test_heatmap_marks_only_the_anomaly():
    anomaly_map = np.full((40, 60), 0.1)
    anomaly_map[10:20, 10:20] = 0.8
    image = rendered(anomaly_map)
    assert image.shape == (40, 60, 4)
    assert tuple(image[15, 15]) == (255, 0, 0, 200)
    assert image[30, 40, 3] == 0


def test_heatmap_of_an_unremarkable_board_is_never_red():
    image = rendered(np.full((40, 60), 0.25))
    assert image[..., 3].max() < 100 and image[..., 1].min() > 150
    assert rendered(np.zeros((40, 60)))[..., 3].max() == 0


def test_large_heatmaps_are_reduced_with_the_same_proportions():
    assert rendered(np.ones((1500, 3000))).shape == (512, 1024, 4)


@pytest.mark.parametrize("data", [b"", b"hello", b"\x89PNG\r\n\x1a\n broken", b"GIF89a"])
def test_unreadable_files(data):
    with pytest.raises(UnreadableImage):
        read_photo(data)
