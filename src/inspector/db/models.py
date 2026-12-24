"""Tables. After a change here, run `alembic revision --autogenerate -m "<what changed>"`."""

import uuid
from datetime import UTC, date, datetime
from enum import StrEnum

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    MetaData,
    String,
    Text,
    TypeDecorator,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class InspectionStatus(StrEnum):
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"  # no verdict: a person decides


class Source(StrEnum):
    LIVE = "live"
    DEMO = "demo"  # imported from the evaluation, with simulated dates and decisions
    VISITOR = "visitor"  # sent to the public demo without the token; deleted after some days


class UTCDateTime(TypeDecorator):
    """Always aware and in UTC. SQLite drops the time zone, so it is put back when reading."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is not None and value.tzinfo is None:
            raise ValueError("Naive datetime")
        return value.astimezone(UTC) if value is not None else None

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def now() -> datetime:
    return datetime.now(UTC)


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={  # stable names, so migrations can refer to them
            "ix": "ix_%(table_name)s_%(column_0_N_name)s",
            "uq": "uq_%(table_name)s_%(column_0_N_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s",
            "pk": "pk_%(table_name)s",
        }
    )
    type_annotation_map = {datetime: UTCDateTime, dict: JSON}


class ProductLine(Base):
    __tablename__ = "product_lines"
    __table_args__ = (CheckConstraint("mode IN ('vlm_fewshot', 'hybrid')", name="mode"),)

    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    mode: Mapped[str] = mapped_column(String(20))
    anomaly_threshold: Mapped[float]
    vlm_model: Mapped[str] = mapped_column(String(100))
    good_board: Mapped[str | None] = mapped_column(Text)
    active: Mapped[bool] = mapped_column(default=True)
    updated_at: Mapped[datetime] = mapped_column(default=now, onupdate=now)

    defect_types: Mapped[list["DefectType"]] = relationship(
        order_by="DefectType.position", cascade="all, delete-orphan"
    )
    references: Mapped[list["ReferenceImage"]] = relationship(
        order_by="ReferenceImage.position", cascade="all, delete-orphan"
    )


class DefectType(Base):
    """A line's catalog, in prompt order. "other" is implicit and never stored."""

    __tablename__ = "defect_types"

    product_line_id: Mapped[str] = mapped_column(
        ForeignKey("product_lines.id", ondelete="CASCADE"), primary_key=True
    )
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    description: Mapped[str] = mapped_column(Text)
    position: Mapped[int]


class ReferenceImage(Base):
    __tablename__ = "reference_images"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    product_line_id: Mapped[str] = mapped_column(
        ForeignKey("product_lines.id", ondelete="CASCADE"), index=True
    )
    image_key: Mapped[str] = mapped_column(String(300))
    position: Mapped[int]


class Batch(Base):
    __tablename__ = "batches"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    product_line_id: Mapped[str] = mapped_column(ForeignKey("product_lines.id"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    expected_boards: Mapped[int]
    source: Mapped[str] = mapped_column(String(10), default=Source.LIVE)
    created_at: Mapped[datetime] = mapped_column(default=now, index=True)


class Inspection(Base):
    __tablename__ = "inspections"
    __table_args__ = (
        UniqueConstraint("batch_id", "board_ref"),  # resending a board never pays twice
        Index("ix_inspections_product_line_id_created_at", "product_line_id", "created_at"),
        Index("ix_inspections_needs_review_created_at", "needs_review", "created_at"),
        CheckConstraint("status IN ('processing', 'completed', 'failed')", name="status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    product_line_id: Mapped[str] = mapped_column(ForeignKey("product_lines.id"))
    batch_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("batches.id"))
    board_ref: Mapped[str | None] = mapped_column(String(200))
    source: Mapped[str] = mapped_column(String(10), default=Source.LIVE)
    created_at: Mapped[datetime] = mapped_column(default=now, index=True)
    started_at: Mapped[datetime] = mapped_column(default=now)  # last attempt
    status: Mapped[str] = mapped_column(String(20), default=InspectionStatus.PROCESSING)
    error: Mapped[str | None] = mapped_column(Text)

    # Configuration it ran with: the line may change later.
    mode: Mapped[str] = mapped_column(String(20))
    vlm_model: Mapped[str] = mapped_column(String(100))
    anomaly_threshold: Mapped[float]

    # The system's result
    verdict: Mapped[str | None] = mapped_column(String(20), index=True)
    defect_type: Mapped[str | None] = mapped_column(String(50), index=True)
    location: Mapped[str | None] = mapped_column(Text)
    severity: Mapped[str | None] = mapped_column(String(10))
    description: Mapped[str] = mapped_column(Text, default="")
    vlm_confidence: Mapped[float | None]
    anomaly_score: Mapped[float | None]
    bbox: Mapped[dict | None]
    needs_review: Mapped[bool] = mapped_column(default=False)

    image_key: Mapped[str] = mapped_column(String(300))
    heatmap_key: Mapped[str | None] = mapped_column(String(300))

    vlm_called: Mapped[bool] = mapped_column(default=False)
    input_tokens: Mapped[int] = mapped_column(default=0)
    output_tokens: Mapped[int] = mapped_column(default=0)
    cache_read_tokens: Mapped[int] = mapped_column(default=0)
    cache_write_tokens: Mapped[int] = mapped_column(default=0)
    cost_usd: Mapped[float] = mapped_column(default=0.0)
    latency_ms: Mapped[float | None]

    decision: Mapped["ReviewDecision | None"] = relationship(
        back_populates="inspection", cascade="all, delete-orphan"
    )


class DailyUsage(Base):
    """Counters behind the public demo's limits. A restart must not reset them."""

    __tablename__ = "daily_usage"

    day: Mapped[date] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(80), primary_key=True)  # never a readable IP address
    count: Mapped[int]


class ReviewDecision(Base):
    """What the operator saw on the board: a label that can be reused, whatever the system said."""

    __tablename__ = "review_decisions"
    __table_args__ = (
        CheckConstraint(
            "(verdict = 'defect' AND defect_type IS NOT NULL)"
            " OR (verdict = 'ok' AND defect_type IS NULL)",
            name="verdict_and_type",
        ),
    )

    inspection_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("inspections.id", ondelete="CASCADE"), primary_key=True
    )
    verdict: Mapped[str] = mapped_column(String(10))
    defect_type: Mapped[str | None] = mapped_column(String(50))
    comment: Mapped[str | None] = mapped_column(Text)
    operator: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(default=now)

    inspection: Mapped[Inspection] = relationship(back_populates="decision")
