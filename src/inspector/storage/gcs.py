class GCSStorage:
    """A private Google Cloud Storage bucket. Credentials come from the environment.

    Tested with a fake client only; the real bucket arrives with the deploy (Phase 5).
    """

    def __init__(self, bucket: str):
        if not bucket:
            raise ValueError("Set INSPECTOR_GCS_BUCKET to use the gcs storage")
        from google.cloud import storage  # lazy: optional dependency

        self.bucket = storage.Client().bucket(bucket)

    def put(self, key: str, data: bytes, content_type: str) -> None:
        self.bucket.blob(key).upload_from_string(data, content_type=content_type)

    def get(self, key: str) -> bytes:
        from google.cloud.exceptions import NotFound

        try:
            return self.bucket.blob(key).download_as_bytes()
        except NotFound as exc:
            raise FileNotFoundError(key) from exc

    def delete(self, key: str) -> None:
        from google.cloud.exceptions import NotFound

        try:
            self.bucket.blob(key).delete()
        except NotFound:
            pass
