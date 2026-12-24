"""Load the evaluation's vlm_fewshot predictions as past inspections, for the dashboard and queue.

    python -m scripts.import_demo                 # 282 good boards + 30 defective ones
    python -m scripts.import_demo --all           # the 562 evaluated boards
    python -m scripts.import_demo --replace       # delete the previous demo data first

What is real: photos, verdicts, reports, tokens, cost and latency, exactly as they came out of the
evaluation, false alarms and missed defects included. The defective boards are picked at random with
a fixed seed, never by result.

What is simulated: dates, batches and the operators' decisions, which come from VisA's own labels.
The last week stays undecided so the review queue has work. Everything is marked source=demo.

With INSPECTOR_ANOMALY_BACKEND=patchcore, boards in review also get their real heatmap.
"""

import argparse
import random
import uuid
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from evals.records import load_records
from inspector.anomaly import build_detector
from inspector.catalog import OTHER, catalog_for
from inspector.config import Settings, get_settings
from inspector.db.models import (
    Batch,
    Inspection,
    InspectionStatus,
    ProductLine,
    ReviewDecision,
    Source,
    now,
)
from inspector.db.session import get_sessions
from inspector.images import read_photo, render_heatmap
from inspector.pipeline import InspectionPipeline
from inspector.schemas import Mode, Verdict
from inspector.storage import ImageStorage, build_storage

NAMESPACE = uuid.UUID("5b0f6a52-6f2c-4c0e-9d5b-3f1f8f0f2a10")  # same boards, same ids every time
PENDING = timedelta(days=7)
OPERATOR = "Demo operator (simulated)"


def select_boards(records: list[dict], defective: int | None, seed: int) -> list[dict]:
    """All the good boards and a random sample of defective ones, blind to the predictions."""
    boards = sorted(
        (r for r in records if r["mode"] == Mode.VLM_FEWSHOT),
        key=lambda r: (r["category"], r["key"]),
    )
    bad = [r for r in boards if r["is_defect"]]
    if defective is not None and defective < len(bad):
        bad = random.Random(seed).sample(bad, defective)
    return [r for r in boards if not r["is_defect"]] + bad


def spread(
    boards: list[dict], weeks: int, end: datetime, tz: ZoneInfo, seed: int
) -> list[tuple[dict, datetime]]:
    """Give each board a moment in a working day (Monday to Friday, 7:00 to 18:00), before `end`."""
    rng = random.Random(seed)
    today = end.astimezone(tz).date()
    days = [today - timedelta(days=i) for i in range(weeks * 7)]
    # Today only counts once its shift is over: no board can be from the future.
    days = [d for d in days if d.weekday() < 5 and _at(d, 18, tz) <= end]
    return sorted(
        (
            (r, _at(rng.choice(days), 7, tz) + timedelta(seconds=rng.randrange(11 * 3600)))
            for r in boards
        ),
        key=lambda item: item[1],
    )


def _at(day: date, hour: int, tz: ZoneInfo) -> datetime:
    return datetime.combine(day, time(hour), tz)


def to_inspection(r: dict, created_at: datetime, threshold: float) -> Inspection:
    usage = r["vlm_usage"]
    return Inspection(
        id=uuid.uuid5(NAMESPACE, f"{r['category']}/{r['key']}"),
        product_line_id=r["category"],
        board_ref=f"{r['category']}/{r['key']}",
        source=Source.DEMO,
        created_at=created_at,
        started_at=created_at,
        status=InspectionStatus.COMPLETED,
        mode=r["mode"],
        vlm_model=usage["model"],
        anomaly_threshold=threshold,
        verdict=r["verdict"],
        defect_type=r["defect_type"],
        location=r["location"],
        severity=r["severity"],
        description=r["description"],
        vlm_confidence=r["vlm_confidence"],
        needs_review=r["verdict"] != Verdict.OK,
        vlm_called=True,
        input_tokens=usage["input_tokens"],
        output_tokens=usage["output_tokens"],
        cache_read_tokens=usage["cache_read_tokens"],
        cache_write_tokens=usage["cache_write_tokens"],
        cost_usd=r["cost_usd"],
        latency_ms=r["latency_ms"],
    )


def simulated_decision(r: dict, created_at: datetime, rng: random.Random) -> ReviewDecision:
    """What an operator who always agrees with VisA's label would answer."""
    defect_type = None
    if r["is_defect"]:
        # Several defects: the one the system named if it is right, otherwise the first.
        known = [t for t in r["true_types"] if t in catalog_for(r["category"])] or [OTHER]
        defect_type = r["defect_type"] if r["defect_type"] in known else known[0]
    return ReviewDecision(
        verdict=Verdict.DEFECT if r["is_defect"] else Verdict.OK,
        defect_type=defect_type,
        operator=OPERATOR,
        comment="Simulated from the VisA label.",
        created_at=created_at + timedelta(minutes=rng.randint(5, 240)),
    )


def import_boards(
    session: Session,
    storage: ImageStorage,
    settings: Settings,
    dated: list[tuple[dict, datetime]],
    end: datetime,
    seed: int,
) -> list[Inspection]:
    rng = random.Random(seed)
    tz = ZoneInfo(settings.timezone)
    thresholds = {line.id: line.anomaly_threshold for line in session.scalars(select(ProductLine))}
    if missing := {r["category"] for r, _ in dated} - thresholds.keys():
        raise SystemExit(
            f"No product lines for {', '.join(sorted(missing))}: run python -m inspector.db.seed"
        )
    heatmaps = None
    if settings.anomaly_backend == "patchcore":
        heatmaps = InspectionPipeline(build_detector(settings), None, settings)

    batches: dict[tuple[str, date, int], Batch] = {}
    sizes: dict[tuple[str, date], int] = {}
    inspections = []
    for r, created_at in dated:
        inspection = to_inspection(r, created_at, thresholds[r["category"]])
        photo = read_photo(Path(r["file"]).read_bytes())
        folder = f"inspections/{inspection.id}"
        inspection.image_key = f"{folder}/image{photo.extension}"
        storage.put(inspection.image_key, photo.data, photo.content_type)

        day = created_at.astimezone(tz).date()
        count = sizes.get((r["category"], day), 0)
        sizes[r["category"], day] = count + 1
        key = (r["category"], day, count // settings.batch_max_boards)
        if key not in batches:
            batches[key] = Batch(
                id=uuid.uuid5(NAMESPACE, "/".join(map(str, key))),
                product_line_id=r["category"],
                name=f"Demo {r['category']} {day.isoformat()}",
                expected_boards=0,
                source=Source.DEMO,
                created_at=created_at,
            )
            session.add(batches[key])
        batches[key].expected_boards += 1
        inspection.batch_id = batches[key].id

        if inspection.needs_review:
            if heatmaps:
                detection = heatmaps.detect(photo.image, r["category"], keep_map=True)
                inspection.heatmap_key = f"{folder}/heatmap.png"
                storage.put(
                    inspection.heatmap_key, render_heatmap(detection.anomaly_map), "image/png"
                )
                inspection.anomaly_score = detection.score
                inspection.bbox = detection.bbox.model_dump() if detection.bbox else None
        decided = inspection.needs_review and created_at < end - PENDING
        inspection.decision = simulated_decision(r, created_at, rng) if decided else None
        inspections.append(inspection)
    session.flush()  # batches first: inspections point to them
    session.add_all(inspections)
    session.commit()
    return inspections


def delete_demo(session: Session, storage: ImageStorage) -> int:
    """Only rows with source=demo, and their files."""
    rows = session.scalars(select(Inspection).where(Inspection.source == Source.DEMO)).all()
    keys = [key for i in rows for key in (i.image_key, i.heatmap_key) if key]
    ids = select(Inspection.id).where(Inspection.source == Source.DEMO)
    options = {"synchronize_session": False}
    session.execute(
        delete(ReviewDecision).where(ReviewDecision.inspection_id.in_(ids)),
        execution_options=options,
    )
    session.execute(
        delete(Inspection).where(Inspection.source == Source.DEMO), execution_options=options
    )
    # A demo batch that somebody added live boards to stays.
    used = select(Inspection.batch_id).where(Inspection.batch_id.is_not(None))
    session.execute(
        delete(Batch).where(Batch.source == Source.DEMO, Batch.id.not_in(used)),
        execution_options=options,
    )
    session.commit()
    session.expunge_all()
    for key in keys:
        storage.delete(key)
    return len(rows)


def latest_run() -> Path:
    runs = sorted(p.parent for p in Path("results/eval-main").glob("*/predictions.jsonl"))
    if not runs:
        raise SystemExit("No predictions in results/eval-main. Use --run <folder>.")
    return runs[-1]


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    parser.add_argument(
        "--run", type=Path, help="evaluation folder (default: last in results/eval-main)"
    )
    parser.add_argument(
        "--defective", type=int, default=30, help="defective boards to pick at random"
    )
    parser.add_argument("--all", action="store_true", help="import every evaluated board")
    parser.add_argument("--weeks", type=int, default=8)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--replace", action="store_true", help="delete previous demo data first")
    args = parser.parse_args()

    settings = get_settings()
    storage = build_storage(settings)
    records = load_records(args.run or latest_run())
    boards = select_boards(records, None if args.all else args.defective, args.seed)
    end = now()
    dated = spread(boards, args.weeks, end, ZoneInfo(settings.timezone), args.seed)
    with get_sessions()() as session:
        if session.scalar(select(Inspection.id).where(Inspection.source == Source.DEMO).limit(1)):
            if not args.replace:
                raise SystemExit("There is demo data already. Use --replace to load it again.")
            print(f"Deleted {delete_demo(session, storage)} demo inspections")
        done = import_boards(session, storage, settings, dated, end, args.seed)

    review = [i for i in done if i.needs_review]
    false_alarms = sum(
        i.needs_review and not r["is_defect"] for i, (r, _) in zip(done, dated, strict=True)
    )
    missed = sum(
        not i.needs_review and r["is_defect"] for i, (r, _) in zip(done, dated, strict=True)
    )
    print(f"Imported {len(done)} boards, {sum(r['is_defect'] for r, _ in dated)} of them defective")
    print(f"In review: {len(review)} ({false_alarms} are good boards), {missed} defects missed")
    print(f"Still pending: {sum(i.decision is None for i in review)}")
    if settings.anomaly_backend != "patchcore":
        print("Without heatmaps: set INSPECTOR_ANOMALY_BACKEND=patchcore to compute them")


if __name__ == "__main__":
    main()
