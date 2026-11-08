from inspector.anomaly.base import AnomalyDetector
from inspector.config import Settings


def build_detector(settings: Settings) -> AnomalyDetector:
    if settings.anomaly_backend == "patchcore":
        from inspector.anomaly.patchcore import PatchCoreDetector

        return PatchCoreDetector(settings.models_dir)
    from inspector.anomaly.mock import MockDetector

    return MockDetector()
