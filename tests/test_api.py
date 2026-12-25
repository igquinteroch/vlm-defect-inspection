"""The whole API over a real database, with a fake VLM and the mock detector."""

import csv
import io
import uuid
from datetime import timedelta

import pytest
from PIL import Image
from sqlalchemy import update

from inspector.anomaly.mock import MockDetector
from inspector.db.models import Inspection, now
from inspector.schemas import Verdict

API = "/api/v1"


def png(image) -> bytes:
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture
def send(client, defect_image):
    def _send(image=defect_image, line="pcb1", **data):
        return client.post(
            f"{API}/inspections",
            files={"image": ("board.png", png(image), "image/png")},
            data={"product_line_id": line, **data},
        )

    return _send


def new_batch(client, boards=3, line="pcb1") -> str:
    body = {"product_line_id": line, "name": "Shift A", "expected_boards": boards}
    response = client.post(f"{API}/batches", json=body)
    assert response.status_code == 201
    return response.json()["id"]


def review(client, inspection_id, **body):
    body = {"operator": "Op 1", **body}
    return client.post(f"{API}/inspections/{inspection_id}/review", json=body)


def test_health_needs_no_database(client):
    assert client.get("/health").json()["status"] == "ok"


# --- one board ----------------------------------------------------------------------------


def test_ok_board_is_stored_without_review_or_heatmap(client, send, vlm):
    response = send()
    assert response.status_code == 201
    body = response.json()
    assert (body["status"], body["verdict"], body["mode"]) == ("completed", "ok", "vlm_fewshot")
    assert body["review_status"] == "not_required"
    assert body["heatmap_url"] is None and body["anomaly_score"] is None
    assert body["cost_usd"] == pytest.approx(0.01)
    assert client.get(f"{API}/inspections/{body['id']}").json() == body
    assert client.get(f"{API}/inspections/{body['id']}/heatmap").status_code == 404


@pytest.mark.parametrize("verdict", ["defect", "uncertain"])
def test_flagged_board_goes_to_review_with_a_heatmap(client, send, vlm, verdict, defect_image):
    vlm.verdict = Verdict(verdict)
    body = send().json()
    assert (body["review_status"], body["heatmap_status"]) == ("pending", "pending")
    assert body["heatmap_url"] is None and body["anomaly_score"] is None  # the verdict comes first
    made = client.post(f"{API}/inspections/{body['id']}/heatmap").json()
    assert made["heatmap_status"] == "ready"
    assert (made["verdict"], made["latency_ms"]) == (body["verdict"], body["latency_ms"])
    body = made
    assert body["bbox"] and body["anomaly_score"] is not None
    heatmap = client.get(body["heatmap_url"])
    image = Image.open(io.BytesIO(heatmap.content))
    assert heatmap.headers["content-type"] == "image/png"
    assert (image.mode, image.size) == ("RGBA", defect_image.size)
    assert client.get(body["image_url"]).content == png(defect_image)
    queue = client.get(f"{API}/reviews/pending").json()
    assert [i["id"] for i in queue["items"]] == [body["id"]]


def test_failed_inspection_goes_to_review(client, send, vlm):
    vlm.error = TimeoutError("no answer")
    response = send()
    body = response.json()
    assert response.status_code == 201
    assert (body["status"], body["verdict"], body["review_status"]) == ("failed", None, "pending")
    assert "no answer" in body["error"]
    assert client.post(f"{API}/inspections/{body['id']}/heatmap").json()["heatmap_url"]


def test_missing_heatmap_does_not_change_the_result(client, send, vlm, monkeypatch):
    vlm.verdict = Verdict.DEFECT

    def broken(anomaly_map):
        raise RuntimeError("no memory")

    monkeypatch.setattr("inspector.services.inspections.render_heatmap", broken)
    body = send().json()
    heatmap = f"{API}/inspections/{body['id']}/heatmap"
    assert client.post(heatmap).status_code == 503
    assert client.get(f"{API}/inspections/{body['id']}").json() == body
    assert (body["verdict"], body["review_status"]) == ("defect", "pending")
    monkeypatch.undo()
    assert client.post(heatmap).json()["heatmap_status"] == "ready"  # it can be tried again


def test_a_heatmap_is_made_once_and_only_for_boards_in_review(client, send, vlm, monkeypatch):
    passed = send().json()
    assert passed["heatmap_status"] == "not_needed"
    assert client.post(f"{API}/inspections/{passed['id']}/heatmap").status_code == 409
    assert client.post(f"{API}/inspections/{uuid.uuid4()}/heatmap").status_code == 404

    vlm.verdict = Verdict.DEFECT
    calls, predict = [], MockDetector.predict

    def counted(self, image, category):
        calls.append(category)
        return predict(self, image, category)

    monkeypatch.setattr(MockDetector, "predict", counted)
    board = send().json()["id"]
    assert calls == []  # the verdict did not wait for PatchCore
    first = client.post(f"{API}/inspections/{board}/heatmap").json()
    assert client.post(f"{API}/inspections/{board}/heatmap").json() == first
    assert calls == ["pcb1"]


def test_hybrid_answers_with_the_heatmap(client, send, vlm):
    client.patch(f"{API}/product-lines/pcb1", json={"mode": "hybrid"})
    vlm.verdict = Verdict.DEFECT
    assert send().json()["heatmap_status"] == "ready"


def test_hybrid_skips_the_vlm_for_a_clean_board(client, send, vlm, clean_image):
    client.patch(f"{API}/product-lines/pcb1", json={"mode": "hybrid"})
    body = send(clean_image).json()
    assert (body["verdict"], body["vlm_called"], body["cost_usd"]) == ("ok", False, 0)
    assert vlm.calls == []
    assert client.get(f"{API}/metrics/summary").json()["total"]["vlm_skipped"] == 1


def test_rejected_uploads(client, send):
    files = {"image": ("notes.txt", b"hello", "text/plain")}
    data = {"product_line_id": "pcb1"}
    assert client.post(f"{API}/inspections", files=files, data=data).status_code == 415
    files = {"image": ("big.png", b"0" * (10 * 1024 * 1024 + 1), "image/png")}
    assert client.post(f"{API}/inspections", files=files, data=data).status_code == 413
    assert send(line="pcb9").status_code == 404
    assert client.get(f"{API}/inspections").json()["total"] == 0


def test_rotated_photo_is_analyzed_upright(client, vlm):
    exif = Image.Exif()
    exif[274] = 6  # the camera was on its side
    buf = io.BytesIO()
    Image.new("RGB", (60, 40), "gray").save(buf, format="JPEG", exif=exif)
    client.post(
        f"{API}/inspections",
        files={"image": ("a.jpg", buf.getvalue(), "image/jpeg")},
        data={"product_line_id": "pcb1"},
    )
    assert vlm.calls[0][0][-1][1].size == (40, 60)


# --- batches ------------------------------------------------------------------------------


def test_batch_progress_and_resending(client, send, vlm):
    batch_id = new_batch(client, boards=2)
    url = f"{API}/batches/{batch_id}"
    assert client.get(url).json()["status"] == "in_progress"

    first = send(batch_id=batch_id, board_ref="A1")
    again = send(batch_id=batch_id, board_ref="A1")
    assert (first.status_code, again.status_code) == (201, 200)
    assert again.json()["id"] == first.json()["id"]
    assert len(vlm.calls) == 1  # not paid twice

    vlm.error = TimeoutError("no answer")
    failed = send(batch_id=batch_id, board_ref="A2").json()
    body = client.get(url).json()
    assert body["status"] == "completed_with_failures"
    assert (body["received"], body["ok"], body["failed"]) == (2, 1, 1)
    assert body["pending_review"] == 1
    assert body["failed_inspection_ids"] == [failed["id"]]

    vlm.error = None
    retried = client.post(f"{API}/inspections/{failed['id']}/retry")
    assert (retried.status_code, retried.json()["verdict"]) == (200, "ok")
    assert retried.json()["error"] is None
    body = client.get(url).json()
    assert (body["status"], body["failed_inspection_ids"]) == ("completed", [])
    assert client.post(f"{API}/inspections/{failed['id']}/retry").status_code == 409


def test_batch_rules(client, send, clean_image):
    batch_id = new_batch(client, boards=1)
    assert send(batch_id=batch_id).status_code == 422  # no board_ref
    assert send(batch_id=str(uuid.uuid4()), board_ref="A1").status_code == 404
    assert send(line="pcb2", batch_id=batch_id, board_ref="A1").status_code == 409
    assert send(batch_id=batch_id, board_ref="A1").status_code == 201
    assert send(clean_image, batch_id=batch_id, board_ref="A1").status_code == 409  # other photo
    assert send(batch_id=batch_id, board_ref="A2").status_code == 409  # full
    body = {"product_line_id": "pcb1", "name": "Too big", "expected_boards": 51}
    assert client.post(f"{API}/batches", json=body).status_code == 422
    assert client.get(f"{API}/batches?product_line_id=pcb1").json()["total"] == 1
    assert client.get(f"{API}/batches?product_line_id=pcb2").json()["items"] == []


def test_interrupted_inspection_counts_as_failed_after_a_while(client, send, sessions):
    batch_id = new_batch(client, boards=1)
    body = send(batch_id=batch_id, board_ref="A1").json()

    def interrupted(minutes):
        values = {"status": "processing", "verdict": None, "needs_review": True}
        with sessions() as session:
            started = now() - timedelta(minutes=minutes)
            session.execute(update(Inspection).values(started_at=started, **values))
            session.commit()

    interrupted(minutes=1)
    detail = client.get(f"{API}/inspections/{body['id']}").json()
    assert (detail["status"], detail["review_status"]) == ("processing", "not_required")
    assert client.get(f"{API}/reviews/pending").json()["total"] == 0
    assert client.get(f"{API}/metrics/summary").json()["total"]["boards"] == 0
    assert client.post(f"{API}/inspections/{body['id']}/retry").status_code == 409
    assert review(client, body["id"], verdict="ok").status_code == 409

    interrupted(minutes=11)
    detail = client.get(f"{API}/inspections/{body['id']}").json()
    assert (detail["status"], detail["review_status"]) == ("failed", "pending")
    assert client.get(f"{API}/reviews/pending").json()["total"] == 1
    assert client.get(f"{API}/inspections?status=failed").json()["total"] == 1
    assert client.get(f"{API}/batches/{batch_id}").json()["failed"] == 1
    assert client.post(f"{API}/inspections/{body['id']}/retry").json()["verdict"] == "ok"


# --- review -------------------------------------------------------------------------------


def test_operator_decision_is_final_and_unique(client, send, vlm):
    vlm.verdict = Verdict.DEFECT
    board = send().json()
    response = review(client, board["id"], verdict="ok", comment="Just dust")
    assert response.status_code == 201
    body = response.json()
    assert (body["verdict"], body["final_verdict"]) == ("defect", "ok")
    assert (body["defect_type"], body["final_defect_type"]) == ("melt", None)
    assert body["review_status"] == "reviewed" and body["review"]["comment"] == "Just dust"
    assert client.get(f"{API}/reviews/pending").json()["total"] == 0
    second = review(client, board["id"], verdict="defect", defect_type="melt")
    assert second.status_code == 409


def test_failed_board_can_be_labeled(client, send, vlm):
    vlm.error = TimeoutError("no answer")
    board = send().json()
    body = review(client, board["id"], verdict="defect", defect_type="other").json()
    assert (body["verdict"], body["final_verdict"]) == (None, "defect")
    assert client.post(f"{API}/inspections/{board['id']}/retry").status_code == 409


def test_review_rules(client, send, vlm):
    vlm.verdict = Verdict.UNCERTAIN
    board = send().json()["id"]
    assert review(client, board, verdict="defect").status_code == 422
    assert review(client, board, verdict="defect", defect_type="rust").status_code == 422
    assert review(client, board, verdict="ok", defect_type="melt").status_code == 422
    assert review(client, board, verdict="uncertain").status_code == 422
    assert review(client, uuid.uuid4(), verdict="ok").status_code == 404
    assert review(client, board, verdict="ok").status_code == 201


# --- history, export and metrics ----------------------------------------------------------


@pytest.fixture
def history(client, send, vlm):
    """pcb1: confirmed defect, false alarm, ok, missed defect. pcb2: uncertain, failed, pending."""
    ids = {}
    for name, line, verdict in (
        ("confirmed", "pcb1", "defect"),
        ("false_alarm", "pcb1", "defect"),
        ("ok", "pcb1", "ok"),
        ("missed", "pcb1", "ok"),
        ("uncertain", "pcb2", "uncertain"),
        ("pending", "pcb2", "defect"),
    ):
        vlm.verdict = Verdict(verdict)
        ids[name] = send(line=line, board_ref=name).json()["id"]
    vlm.error = TimeoutError("no answer")
    ids["failed"] = send(line="pcb2", board_ref="=1+1").json()["id"]
    vlm.error = None
    review(client, ids["confirmed"], verdict="defect", defect_type="bent")
    review(client, ids["false_alarm"], verdict="ok")
    review(client, ids["missed"], verdict="defect", defect_type="scratch")
    review(client, ids["uncertain"], verdict="ok", comment="Fine, señor")
    return ids


@pytest.mark.parametrize(
    ("query", "expected"),
    [
        ("product_line_id=pcb2", {"uncertain", "failed", "pending"}),
        ("verdict=defect", {"confirmed", "false_alarm", "pending"}),
        ("final_verdict=defect", {"confirmed", "missed", "pending"}),
        ("defect_type=bent", {"confirmed"}),
        ("defect_type=melt", {"pending"}),
        ("status=failed", {"failed"}),
        ("review_status=pending", {"failed", "pending"}),
        ("review_status=not_required", {"ok"}),
        ("review_status=reviewed&product_line_id=pcb2", {"uncertain"}),
        ("source=demo", set()),
        ("created_from=2099-01-01T00:00:00Z", set()),
    ],
)
def test_history_filters(client, history, query, expected):
    page = client.get(f"{API}/inspections?{query}").json()
    assert {i["id"] for i in page["items"]} == {history[name] for name in expected}
    assert page["total"] == len(expected)


def test_history_pages_and_order(client, history):
    pages = [client.get(f"{API}/inspections?limit=4&offset={n}").json() for n in (0, 4)]
    items = [i for page in pages for i in page["items"]]
    assert [len(p["items"]) for p in pages] == [4, 3] and pages[0]["total"] == 7
    dates = [i["created_at"] for i in items]
    assert dates == sorted(dates, reverse=True) and len({i["id"] for i in items}) == 7
    assert client.get(f"{API}/inspections?created_from=2026-01-01T00:00:00").status_code == 422


def test_csv_export(client, history):
    response = client.get(f"{API}/inspections/export.csv?product_line_id=pcb2")
    assert response.headers["content-type"].startswith("text/csv")
    assert response.content.startswith(b"\xef\xbb\xbf")
    rows = {r["id"]: r for r in csv.DictReader(io.StringIO(response.content.decode("utf-8-sig")))}
    assert set(rows) == {history[n] for n in ("uncertain", "failed", "pending")}
    assert rows[history["uncertain"]]["operator_comment"] == "Fine, señor"
    assert rows[history["uncertain"]]["final_verdict"] == "ok"
    assert rows[history["failed"]]["board_ref"] == "'=1+1"  # not a formula


def test_summary(client, history):
    body = client.get(f"{API}/metrics/summary").json()
    total, lines = body["total"], {line["product_line_id"]: line for line in body["by_line"]}
    assert (total["boards"], total["failed"], total["defects"]) == (7, 1, 3)
    assert (total["sent_to_review"], total["pending_review"], total["reviewed"]) == (5, 2, 4)
    assert total["review_rate"] == pytest.approx(5 / 7)
    # Confirmed by a person: the flag they agreed with and the defect the system had passed.
    assert total["operator_defects"] == 2
    assert total["confirmed_defect_rate"] == pytest.approx(2 / 7)
    assert total["cost_usd"] == pytest.approx(0.06)
    assert (total["vlm_calls"], total["vlm_skipped"]) == (6, 0)
    pcb1 = lines["pcb1"]
    assert (pcb1["confirmed_defects"], pcb1["false_alarms"], pcb1["missed_defects"]) == (1, 1, 1)
    assert (pcb1["flags_reviewed"], pcb1["flags_confirmed_rate"]) == (2, 0.5)
    assert lines["pcb2"]["flags_confirmed_rate"] is None  # its flag has no decision yet
    assert pcb1["agreement_rate"] == pytest.approx(1 / 3)
    assert lines["pcb2"]["agreement_rate"] is None  # uncertain does not count
    empty = client.get(f"{API}/metrics/summary?product_line_id=pcb3").json()
    assert empty["total"]["boards"] == 0 and empty["total"]["defect_rate"] is None
    assert empty["total"]["confirmed_defect_rate"] is None
    assert empty["by_line"] == []


def test_defect_types(client, history):
    rows = client.get(f"{API}/metrics/defect-types").json()
    assert {(r["product_line_id"], r["defect_type"], r["boards"], r["share"]) for r in rows} == {
        ("pcb1", "bent", 1, 0.5),
        ("pcb1", "scratch", 1, 0.5),
        ("pcb2", "melt", 1, 1.0),
    }


def test_trend_uses_the_plants_days(client, send, sessions):
    from datetime import UTC, datetime

    # 03:00 UTC on Monday 7 is still Sunday 6 in Mexico City.
    for moment in (datetime(2026, 12, 7, 3, tzinfo=UTC), datetime(2026, 12, 7, 15, tzinfo=UTC)):
        body = send().json()
        with sessions() as session:
            session.get(Inspection, uuid.UUID(body["id"])).created_at = moment
            session.commit()
    period = "date_from=2026-12-06&date_to=2026-12-08"
    days = client.get(f"{API}/metrics/trend?granularity=day&{period}").json()
    assert [(p["start"], p["boards"]) for p in days["points"]] == [
        ("2026-12-06", 1),
        ("2026-12-07", 1),
        ("2026-12-08", 0),
    ]
    weeks = client.get(f"{API}/metrics/trend?{period}").json()
    assert [(p["start"], p["boards"]) for p in weeks["points"]] == [
        ("2026-11-30", 1),
        ("2026-12-07", 1),
    ]
    one = client.get(f"{API}/metrics/trend?granularity=day&date_from=2026-12-07&date_to=2026-12-07")
    assert [p["boards"] for p in one.json()["points"]] == [1]
    assert len(client.get(f"{API}/metrics/trend").json()["points"]) == 12
    for wrong in (
        "date_from=2020-01-01&granularity=day",
        "date_from=2027-01-10&date_to=2027-01-01",
    ):
        assert client.get(f"{API}/metrics/trend?{wrong}").status_code == 422


# --- product lines ------------------------------------------------------------------------


def test_lines_start_with_the_evaluated_configuration(client):
    lines = client.get(f"{API}/product-lines").json()
    assert [line["id"] for line in lines] == ["pcb1", "pcb2", "pcb3", "pcb4"]
    assert {line["mode"] for line in lines} == {"vlm_fewshot"}
    assert [line["anomaly_threshold"] for line in lines] == [0.499, 0.421, 0.354, 0.336]
    assert [t["id"] for t in lines[0]["defect_types"]] == ["bent", "melt", "scratch", "missing"]


def test_changes_apply_to_new_boards_only(client, send, vlm):
    before = send().json()
    catalog = [{"id": "scratch", "description": "a mark"}, {"id": "rust", "description": "rust"}]
    changes = {"mode": "hybrid", "defect_types": catalog, "anomaly_threshold": 0.1}
    response = client.patch(f"{API}/product-lines/pcb1", json=changes)
    assert response.status_code == 200 and response.json()["defect_types"] == catalog
    vlm.verdict, vlm.defect_type = Verdict.DEFECT, "rust"
    after = send().json()
    assert (after["mode"], after["anomaly_threshold"]) == ("hybrid", 0.1)
    assert vlm.calls[-1][2] == ["scratch", "rust", "other"]
    assert client.get(f"{API}/inspections/{before['id']}").json()["mode"] == "vlm_fewshot"


@pytest.mark.parametrize(
    "changes",
    [
        {"mode": "vlm_only"},
        {"anomaly_threshold": 1.5},
        {"vlm_model": "unknown"},
        {"name": None},
        {"typo": 1},
        {"defect_types": [{"id": "other", "description": "x"}]},
        {"defect_types": [{"id": "a", "description": "x"}, {"id": "a", "description": "y"}]},
    ],
)
def test_invalid_line_changes(client, changes):
    assert client.patch(f"{API}/product-lines/pcb1", json=changes).status_code == 422


def test_inactive_line_accepts_no_boards(client, send):
    client.patch(f"{API}/product-lines/pcb1", json={"active": False})
    assert send().status_code == 409


def test_references_reach_the_vlm(client, send, settings, vlm, clean_image):
    settings.vlm_backend = "anthropic"  # the VLM is still the fake one
    assert send().status_code == 409  # few-shot without references

    url = f"{API}/product-lines/pcb1/references"
    files = {"image": ("good.png", png(clean_image), "image/png")}
    line = client.post(url, files=files).json()
    assert client.get(line["references"][0]["url"]).content == png(clean_image)
    assert send().status_code == 201
    images, _, _, shared = vlm.calls[-1]
    assert (len(images), shared) == (2, 1)

    reference = line["references"][0]
    assert (
        client.delete(f"{API}/product-lines/pcb2/references/{reference['id']}").status_code == 404
    )
    assert client.delete(reference["url"]).status_code == 204
    assert client.get(reference["url"]).status_code == 404
    for _ in range(5):
        assert client.post(url, files=files).status_code == 201
    assert client.post(url, files=files).status_code == 409


# --- documentation ------------------------------------------------------------------------


def test_openapi_is_complete(client):
    spec = client.get("/openapi.json").json()
    tags = {t["name"] for t in spec["tags"]}
    operations = [op for path in spec["paths"].values() for op in path.values()]
    assert len({op["operationId"] for op in operations}) == len(operations)
    for op in operations:
        assert op["summary"] and op["description"], op["operationId"]
        assert set(op["tags"]) <= tags
    for path, methods in spec["paths"].items():
        if "{" in path:
            assert all("404" in op["responses"] for op in methods.values()), path
