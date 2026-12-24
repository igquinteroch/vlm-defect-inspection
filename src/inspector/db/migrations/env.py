from alembic import context

from inspector.config import get_settings
from inspector.db.models import Base
from inspector.db.session import make_engine


def render_item(type_, obj, autogen_context):
    """Write our date type as the plain SQLAlchemy one, so migrations do not import the app."""
    if type_ == "type" and type(obj).__name__ == "UTCDateTime":
        return "sa.DateTime(timezone=True)"
    return False


url = context.config.attributes.get("url") or get_settings().database_url
with make_engine(url).connect() as connection:
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        render_as_batch=connection.dialect.name == "sqlite",
        render_item=render_item,
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()
