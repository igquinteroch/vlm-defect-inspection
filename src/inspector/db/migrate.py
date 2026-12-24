"""Apply the migrations: python -m inspector.db.migrate (same as `alembic upgrade head`)."""

from pathlib import Path

from alembic import command
from alembic.config import Config

from inspector.config import get_settings


def alembic_config(url: str) -> Config:
    config = Config()
    config.set_main_option("script_location", str(Path(__file__).with_name("migrations")))
    config.attributes["url"] = url
    return config


def migrate(url: str) -> None:
    command.upgrade(alembic_config(url), "head")


if __name__ == "__main__":
    migrate(get_settings().database_url)
    print("Database is up to date")
