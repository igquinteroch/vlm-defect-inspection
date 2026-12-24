from inspector.config import Settings
from inspector.storage.base import ImageStorage


def build_storage(settings: Settings) -> ImageStorage:
    if settings.storage_backend == "gcs":
        from inspector.storage.gcs import GCSStorage

        return GCSStorage(settings.gcs_bucket)
    from inspector.storage.local import LocalStorage

    return LocalStorage(settings.storage_dir)
