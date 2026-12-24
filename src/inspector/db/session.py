from functools import lru_cache

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from inspector.config import get_settings


def make_engine(url: str) -> Engine:
    for prefix in (
        "postgres://",
        "postgresql://",
    ):  # as Neon gives it; psycopg 3 is what we install
        if url.startswith(prefix):
            url = "postgresql+psycopg://" + url.removeprefix(prefix)
    if not url.startswith("sqlite"):
        return create_engine(url, pool_pre_ping=True)  # Neon closes idle connections
    options = {"connect_args": {"check_same_thread": False}}
    if url in ("sqlite://", "sqlite:///:memory:"):
        options["poolclass"] = StaticPool  # one shared connection, or each would be a new database
    engine = create_engine(url, **options)
    event.listen(engine, "connect", lambda c, _: c.execute("PRAGMA foreign_keys=ON"))
    return engine


def make_sessions(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(engine, expire_on_commit=False)


@lru_cache
def get_sessions() -> sessionmaker[Session]:
    return make_sessions(make_engine(get_settings().database_url))
