from functools import lru_cache
from pathlib import Path
from typing import Literal, Self

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

MIN_TOKEN_LENGTH = 24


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
    # Load the models in a thread when the API starts, instead of in the first inspection.
    preload_on_start: bool = False

    # Persistence. Same user, password and database as docker-compose.yml.
    database_url: str = "postgresql+psycopg://inspector:inspector@localhost:5439/inspector"
    storage_backend: Literal["local", "gcs"] = "local"
    storage_dir: Path = Path("storage")  # local backend
    gcs_bucket: str = ""  # gcs backend

    # API
    cors_origins: list[str] = ["http://localhost:3000"]  # JSON list in the environment
    timezone: str = "America/Mexico_City"  # the plant's days, for trends
    batch_max_boards: int = 50

    # Public demo. Off, the API is open: for a computer or a private network. On, visitors read the
    # demo data and inspect a few boards a day, and everything else needs the token.
    public_demo: bool = False
    admin_token: SecretStr = SecretStr("")
    visitor_daily_limit: int = Field(5, ge=0)  # boards per IP address
    visitors_daily_limit: int = Field(20, ge=0)  # boards of all visitors: bounds the VLM's cost
    visitor_retention_days: int = Field(7, ge=1)  # the bucket's lifecycle rule must match
    # Proxies in front of the API that append the caller's address to X-Forwarded-For. 0 ignores
    # the header, since anybody could write it. Cloud Run is 1.
    trusted_proxies: int = Field(0, ge=0)

    # VLM
    vlm_model: str = "claude-sonnet-5-6"
    vlm_max_tokens: int = 4000  # includes thinking
    vlm_effort: Literal["low", "medium", "high"] = "low"
    reference_images_dir: Path = Path("data/references")  # few-shot "good" examples

    @model_validator(mode="after")
    def _public_demo_needs_a_token(self) -> Self:
        if self.public_demo and len(self.admin_token.get_secret_value()) < MIN_TOKEN_LENGTH:
            raise ValueError(
                f"INSPECTOR_PUBLIC_DEMO needs INSPECTOR_ADMIN_TOKEN, {MIN_TOKEN_LENGTH} characters "
                "or longer"
            )
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
