from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from inspector.db.models import Inspection, Source
from inspector.db.seed import seed
from inspector.schemas import Mode
from scripts.import_demo import PENDING, delete_demo, import_boards, select_boards, spread

TZ = ZoneInfo("America/Mexico_City")
END = datetime(2026, 12, 24, 18, tzinfo=UTC)


def record(path, n, is_defect, verdict, mode=Mode.VLM_FEWSHOT):
    found = verdict == "defect"
    return {
        "file": str(path),
        "key": f"test/{'bad' if is_defect else 'good'}/{n:03}.JPG",
        "category": "pcb1",
        "mode": mode,
        "is_defect": is_defect,
        "true_types": ["bent", "melt"] if is_defect else [],
        "verdict": verdict,
        "defect_type": "melt" if found else None,
        "location": None,
        "severity": "none",
        "description": "As it came out.",
        "vlm_confidence": 0.8,
        "vlm_usage": {
            "model": "claude-sonnet-5-6",
            "input_tokens": 10,
            "output_tokens": 5,
            "cache_read_tokens": 0,
            "cache_write_tokens": 0,
        },
        "cost_usd": 0.01,
        "latency_ms": 1000.0,
    }


@pytest.fixture
def records(tmp_path, clean_image):
    path = tmp_path / "board.png"
    clean_image.save(path)
    good = [record(path, n, False, "defect" if n < 5 else "ok") for n in range(40)]
    bad = [record(path, n, True, "ok" if n < 10 else "defect") for n in range(20)]
    other_mode = [record(path, 0, True, "defect", Mode.HYBRID)]
    return good + bad + other_mode


def test_selection_ignores_the_predictions(records):
    chosen = select_boards(records, 8, seed=42)
    flipped = [r | {"verdict": "ok"} for r in records]
    assert [r["key"] for r in chosen] == [r["key"] for r in select_boards(flipped, 8, seed=42)]
    assert sum(r["is_defect"] for r in chosen) == 8 and len(chosen) == 48
    assert len(select_boards(records, None, seed=42)) == 60


def test_dates_are_working_hours_in_the_past(records):
    dated = spread(select_boards(records, None, 1), 8, END, TZ, seed=1)
    for _, moment in dated:
        local = moment.astimezone(TZ)
        assert local.weekday() < 5 and 7 <= local.hour < 18
        assert END - timedelta(weeks=8, days=1) < moment < END


def test_import_keeps_results_and_leaves_the_last_week_pending(
    client, sessions, storage, settings, records
):
    dated = spread(select_boards(records, None, 1), 4, END, TZ, seed=1)
    with sessions() as session:
        done = import_boards(session, storage, settings, dated, END, seed=1)
    truth = {f"pcb1/{r['key']}": r for r, _ in dated}
    assert {i.verdict for i in done} == {"ok", "defect"}
    for i in done:
        r = truth[i.board_ref]
        assert (i.source, i.verdict, i.cost_usd) == (Source.DEMO, r["verdict"], r["cost_usd"])
        assert i.needs_review == (r["verdict"] != "ok")
        recent = i.created_at >= END - PENDING
        assert (i.decision is None) == (not i.needs_review or recent)
        if i.decision:
            assert i.decision.verdict == ("defect" if r["is_defect"] else "ok")
            assert i.decision.defect_type == ("melt" if r["is_defect"] else None)
            assert "simulated" in i.decision.operator
    total = client.get("/api/v1/metrics/summary?source=demo").json()["total"]
    assert (total["boards"], total["sent_to_review"]) == (60, 15)
    batches = client.get("/api/v1/batches?limit=200").json()["items"]
    assert sum(b["expected_boards"] for b in batches) == 60
    assert {b["status"] for b in batches} == {"completed"}


def test_delete_only_removes_demo_data(client, sessions, storage, settings, records):
    dated = spread(select_boards(records, 5, 1), 4, END, TZ, seed=1)
    with sessions() as session:
        seed(session, storage, settings)
        import_boards(session, storage, settings, dated, END, seed=1)
        live = Inspection(
            product_line_id="pcb1",
            image_key="inspections/live/image.png",
            mode="hybrid",
            vlm_model="m",
            anomaly_threshold=0.5,
        )
        session.add(live)
        session.commit()
        storage.put(live.image_key, b"x", "image/png")
        assert delete_demo(session, storage) == 45
    assert storage.get("inspections/live/image.png") == b"x"
    assert client.get("/api/v1/inspections").json()["total"] == 1
    assert client.get("/api/v1/batches").json()["total"] == 0
    assert len(list((settings.storage_dir / "inspections").rglob("*.png"))) == 1
