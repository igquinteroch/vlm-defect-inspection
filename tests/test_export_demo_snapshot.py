import json

import pytest
from PIL import Image

from inspector.api.schemas import InspectionOut, ProductLineOut, SummaryOut
from inspector.db.models import Inspection, ProductLine, ReferenceImage, Source
from inspector.schemas import Verdict
from scripts import export_demo_snapshot as snapshot
from tests.test_api import API, png


@pytest.fixture
def folders(tmp_path, monkeypatch):
    monkeypatch.setattr(snapshot, "DATA_DIR", tmp_path / "data")
    monkeypatch.setattr(snapshot, "PUBLIC_DIR", tmp_path / "demo")
    return tmp_path


def test_snapshot_matches_the_api(client, sessions, storage, vlm, folders):
    image = Image.new("RGB", (1920, 1280), (60, 60, 60))
    image.paste((0, 0, 0), (1000, 500, 1400, 800))  # what the mock detector points at
    photo = png(image)

    def send() -> str:
        files = {"image": ("board.png", photo, "image/png")}
        body = client.post(f"{API}/inspections", files=files, data={"product_line_id": "pcb1"})
        return body.json()["id"]

    send()  # live: must not be exported
    passed = send()
    vlm.verdict = Verdict.DEFECT
    flagged = send()
    client.post(f"{API}/inspections/{flagged}/heatmap")
    with sessions() as session:
        for board in session.query(Inspection):
            if str(board.id) in (passed, flagged):
                board.source = Source.DEMO
        storage.put("references/r.png", photo, "image/png")
        line = session.get(ProductLine, "pcb1")
        line.references.append(ReferenceImage(image_key="references/r.png", position=0))
        session.commit()

    (folders / "demo").mkdir()
    (folders / "demo" / "ATTRIBUTION.md").write_text("VisA")
    snapshot.export_boards(client, workers=1)  # in-memory SQLite has a single connection

    def load(name):
        return json.loads((folders / "data" / name).read_text())

    boards = {str(b.id): b for b in map(InspectionOut.model_validate, load("inspections.json"))}
    assert set(boards) == {passed, flagged}
    assert boards[passed].heatmap_url is None and boards[flagged].heatmap_url
    for url in (boards[flagged].image_url, boards[flagged].heatmap_url):
        with Image.open(folders / url.removeprefix("/")) as image:
            assert max(image.size) <= 960 and image.format == "WEBP"
    original = client.get(f"{API}/inspections/{flagged}").json()["bbox"]
    assert boards[flagged].bbox.x1 == pytest.approx(original["x1"] / 2, abs=1)

    pcb1 = ProductLineOut.model_validate(load("product-lines.json")[0])
    assert (folders / pcb1.references[0].url.removeprefix("/")).exists()
    metrics = load("metrics.json")
    assert set(metrics) == {"all", "pcb1", "pcb2", "pcb3", "pcb4"}
    assert SummaryOut.model_validate(metrics["all"]["summary"]).total.boards == 2
    assert sum(p["boards"] for p in metrics["pcb1"]["trend"]["points"]) == 2
    assert flagged in (folders / "demo/exports/pcb1.csv").read_text("utf-8-sig")
    assert (folders / "demo" / "ATTRIBUTION.md").exists()


def test_hybrid_breakdown():
    def board(is_defect, verdict, vlm_called, mode="hybrid"):
        return dict(is_defect=is_defect, verdict=verdict, vlm_called=vlm_called, mode=mode)

    assert snapshot.hybrid_breakdown(
        [
            board(True, "defect", True),
            board(True, "ok", False),
            board(True, "ok", True),
            board(True, "uncertain", True),
            board(False, "ok", True),
            board(False, "defect", True),
            board(False, "ok", False),
            board(True, "ok", True, mode="vlm_only"),
        ]
    ) == {
        "defects": 4,
        "missed": 3,
        "missed_by_patchcore": 1,
        "missed_by_vlm": 2,
        "patchcore_false_alarms": 2,
        "false_alarms_removed_by_vlm": 1,
    }
