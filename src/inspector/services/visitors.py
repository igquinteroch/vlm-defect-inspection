"""What a public demo allows without the token: a few boards a day, kept for a few days."""

import hashlib
import hmac
import ipaddress
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import delete, exists, select
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.orm import Session

from inspector.config import Settings
from inspector.db.models import Batch, DailyUsage, Inspection, Source, now
from inspector.services.errors import LimitReached
from inspector.storage import ImageStorage

ALL = "all"
PURGE_AT_ONCE = 20  # inspections deleted per request, so nobody waits long


@dataclass(frozen=True)
class Visitor:
    key: str  # identifies the address for one day, without storing it
    day: date


def identify(address: str, settings: Settings) -> Visitor:
    """An IPv6 user owns a whole /64 network, so that is what counts as one address."""
    try:
        ip = ipaddress.ip_address(address)
        if ip.version == 6:
            ip = ip.ipv4_mapped or ipaddress.ip_network((ip, 64), strict=False).network_address
        address = str(ip)
    except ValueError:
        pass  # not an address: the text itself is the identity
    day = datetime.now(ZoneInfo(settings.timezone)).date()
    secret = settings.admin_token.get_secret_value().encode()
    digest = hmac.new(secret, f"{day}|{address}".encode(), hashlib.sha256).hexdigest()
    return Visitor(digest[:32], day)


def _count_one(session: Session, day: date, key: str, limit: int) -> bool:
    """One statement checks and counts, so two requests at once cannot both take the last place."""
    if limit < 1:
        return False
    insert = (sqlite if session.get_bind().dialect.name == "sqlite" else postgresql).insert
    query = insert(DailyUsage).values(day=day, key=key, count=1)
    query = query.on_conflict_do_update(
        index_elements=[DailyUsage.day, DailyUsage.key],
        set_={"count": DailyUsage.count + 1},
        where=DailyUsage.count < limit,
    )
    # Over the limit nothing is written, so nothing comes back.
    return session.scalar(query.returning(DailyUsage.count)) is not None


def count_inspection(session: Session, visitor: Visitor, settings: Settings) -> None:
    """Does not commit: it is stored together with the inspection it pays for, or not at all."""
    if not _count_one(session, visitor.day, visitor.key, settings.visitor_daily_limit):
        raise LimitReached(
            f"You have used today's {settings.visitor_daily_limit} live inspections. "
            "Come back tomorrow, or keep exploring the demo data."
        )
    if not _count_one(session, visitor.day, ALL, settings.visitors_daily_limit):
        raise LimitReached(
            "The live inspections shared by all visitors are used up for today. "
            "Come back tomorrow, or keep exploring the demo data."
        )


def count_batch(session: Session, visitor: Visitor, boards: int, settings: Settings) -> None:
    left = remaining(session, visitor, settings)
    if boards > left:
        raise LimitReached(f"You can inspect {left} more boards today, not {boards}.")
    if not _count_one(session, visitor.day, f"batch:{visitor.key}", settings.visitor_daily_limit):
        raise LimitReached("You have created too many batches today.")


def remaining(session: Session, visitor: Visitor, settings: Settings) -> int:
    query = select(DailyUsage.key, DailyUsage.count).where(
        DailyUsage.day == visitor.day, DailyUsage.key.in_([visitor.key, ALL])
    )
    used = {key: count for key, count in session.execute(query)}
    own = settings.visitor_daily_limit - used.get(visitor.key, 0)
    shared = settings.visitors_daily_limit - used.get(ALL, 0)
    return max(0, min(own, shared))


def delete_expired(session: Session, storage: ImageStorage, settings: Settings) -> int:
    """Delete visitors' boards after the retention period, with their photos and decisions.

    It runs when a visitor sends a board, as nothing works in the background. In production the
    bucket's lifecycle rule deletes the photos on time even if nobody comes.
    """
    limit = now() - timedelta(days=settings.visitor_retention_days)
    expired = session.scalars(
        select(Inspection)
        .where(Inspection.source == Source.VISITOR, Inspection.created_at < limit)
        .order_by(Inspection.created_at)
        .limit(PURGE_AT_ONCE)
    ).all()
    for inspection in expired:
        # Files first: if the storage fails, the row stays and the next request tries again.
        for key in (inspection.image_key, inspection.heatmap_key):
            if key:
                storage.delete(key)
        session.delete(inspection)
    session.flush()
    session.execute(
        delete(Batch).where(
            Batch.source == Source.VISITOR,
            Batch.created_at < limit,
            ~exists().where(Inspection.batch_id == Batch.id),
        )
    )
    session.execute(delete(DailyUsage).where(DailyUsage.day < limit.date()))
    session.commit()
    return len(expired)
