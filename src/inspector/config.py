from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration, read from environment variables or a .env file."""

    model_config = SettingsConfigDict(env_file=".env", env_prefix="INSPECTOR_", extra="ignore")

    # Which backends to use. "mock" keeps the API runnable with no GPU and no API key.
    anomaly_backend: Literal["mock", "patchcore"] = "mock"
    vlm_backend: Literal["mock", "anthropic"] = "mock"

    # Anomaly detection
    models_dir: Path = Path("models")
    # Lines in inspector/thresholds.json use their own calibrated value instead of this one.
    anomaly_threshold: float = 0.5  # image-level score from which an image is flagged
    # The region sent to the VLM: pixels above this share of the heatmap's own maximum.
    heatmap_peak_fraction: float = 0.7
    crop_padding: int = 24

    # Persistence. Same user, password and database as docker-compose.yml.
    database_url: str = "postgresql+psycopg://inspector:inspector@localhost:5439/inspector"
    storage_backend: Literal["local", "gcs"] = "local"
    storage_dir: Path = Path("storage")  # local backend
    gcs_bucket: str = ""  # gcs backend

    # API
    cors_origins: list[str] = ["http://localhost:3000"]  # JSON list in the environment
    timezone: str = "America/Mexico_City"  # the plant's days, for trends
    batch_max_boards: int = 50

    # VLM
    vlm_model: str = "claude-sonnet-5-6"
    vlm_max_tokens: int = 4000  # includes thinking
    vlm_effort: Literal["low", "medium", "high"] = "low"
    reference_images_dir: Path = Path("data/references")  # few-shot "good" examples


@lru_cache
def get_settings() -> Settings:
    return Settings()
