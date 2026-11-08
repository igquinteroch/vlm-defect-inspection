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
    anomaly_threshold: float = 0.5  # image-level score above which an image is flagged
    heatmap_threshold: float = 0.5  # pixel-level threshold used to build the defect region
    crop_padding: int = 24

    # VLM
    vlm_model: str = "claude-sonnet-5-5"
    vlm_max_tokens: int = 600
    reference_images_dir: Path = Path("data/references")  # few-shot "good" examples


@lru_cache
def get_settings() -> Settings:
    return Settings()
