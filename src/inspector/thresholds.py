"""Anomaly-score threshold per product line, chosen by scripts/choose_thresholds.py.

They only make sense for the PatchCore models they were measured on, so the mock detector and lines
without an entry use Settings.anomaly_threshold.
"""

import json
from pathlib import Path

from inspector.config import Settings

THRESHOLDS_FILE = Path(__file__).with_name("thresholds.json")


def load_thresholds(settings: Settings, path: Path = THRESHOLDS_FILE) -> dict[str, float]:
    if settings.anomaly_backend != "patchcore" or not path.is_file():
        return {}
    entries = json.loads(path.read_text())["categories"]
    return {category: entry["threshold"] for category, entry in entries.items()}
