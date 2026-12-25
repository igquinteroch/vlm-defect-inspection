"""The API as a public demo: what visitors can read, how much they can inspect, and the token."""

import uuid
from datetime import timedelta

import pytest
from pydantic import SecretStr, ValidationError
from sqlalchemy import func, select, update

from inspector.config import Settings
from inspector.db.models import Batch, DailyUsage, Inspection, Source, now
from inspector.schemas import Verdict
from inspector.services.visitors import identify
from tests.test_api import API, new_batch, png, review

TOKEN = "a-test-token-long-enough-to-pass"
ADMIN = {"Authorization": f"Bearer {TOKEN}"}


@pytest.fixture
def settings(settings) -> Settings:
    settings.public_demo = True
    settings.admin_token = SecretStr(TOKEN)
    settings.trusted_proxies = 1
    settings.visitor_daily_limit = 2
    settings.visitors_daily_limit = 3
    return settings


@pytest.fixture
def send(client, defect_image):
    def _send(ip="203.0.113.1", headers=None, **data):
        return client.post(
            f"{API}/inspections",
            files={"image": ("board.png", png(defect_image), "image/png")},
            data={"product_line_id": "pcb1", **data},
            headers={"X-Forwarded-For": ip, **(headers or {})},
        )

    return _send


def test_a_public_demo_does_not_start_without_a_long_token():
    for token in ("", "short"):
        with pytest.raises(ValidationError, match="ADMIN_TOKEN"):
            Settings(_env_file=None, public_demo=True, admin_token=token)


def test_visitors_only_list_demo_boards(client, send, vlm, sessions):
    vlm.verdict = Verdict.DEFECT
    demo, mine = send(headers=ADMIN).json()["id"], send().json()["id"]
    with sessions() as session:
        session.execute(
            update(Inspection).where(Inspection.id == uuid.UUID(demo)).values(source=Source.DEMO)
        )
        session.commit()

    for path in ("inspections", "reviews/pending"):
        assert [i["id"] for i in client.get(f"{API}/{path}").json()["items"]] == [demo]
        assert client.get(f"{API}/{path}", headers=ADMIN).json()["total"] == 2
    assert client.get(f"{API}/metrics/summary").json()["total"]["boards"] == 1
    assert [t["boards"] for t in client.get(f"{API}/metrics/defect-types").json()] == [1]
    assert sum(p["boards"] for p in client.get(f"{API}/metrics/trend").json()["points"]) == 1
    export = client.get(f"{API}/inspections/export.csv").text
    assert demo in export and mine not in export

    for path in (
        "inspections",
        "inspections/export.csv",
        "metrics/summary",
        "metrics/defect-types",
        "metrics/trend",
        "batches",
    ):
        for source in ("live", "visitor"):
            assert client.get(f"{API}/{path}?source={source}").status_code == 401, path


def test_visitors_read_their_own_result_with_its_id(client, send, vlm):
    vlm.verdict = Verdict.DEFECT
    body = send().json()
    assert body["source"] == "visitor"
    assert client.get(f"{API}/inspections/{body['id']}").json() == body
    assert client.get(body["image_url"]).status_code == 200
    left = client.get(f"{API}/access").json()["remaining_today"]
    made = client.post(f"{API}/inspections/{body['id']}/heatmap").json()
    assert client.get(made["heatmap_url"]).status_code == 200
    assert client.get(f"{API}/access").json()["remaining_today"] == left  # it costs nothing


def test_every_change_needs_the_token(client, send):
    board = send().json()["id"]
    reference = uuid.uuid4()
    image = {"image": ("r.png", b"", "image/png")}
    calls = [
        lambda h: client.patch(f"{API}/product-lines/pcb1", json={"name": "x"}, headers=h),
        lambda h: client.post(f"{API}/product-lines/pcb1/references", files=image, headers=h),
        lambda h: client.delete(f"{API}/product-lines/pcb1/references/{reference}", headers=h),
        lambda h: client.post(
            f"{API}/inspections/{board}/review", json={"verdict": "ok", "operator": "x"}, headers=h
        ),
    ]
    expected = [200, 415, 404, 201]
    for call, status in zip(calls, expected, strict=True):
        assert call({}).status_code == 401
        assert call({"Authorization": "Bearer wrong"}).status_code == 401
        assert call(ADMIN).status_code == status


def test_no_other_operation_changes_data_without_the_token(client):
    """A new endpoint has to be added here on purpose if visitors may use it."""
    spec = client.get("/openapi.json").json()
    writes = {
        (method, path.removeprefix(API))
        for path, methods in spec["paths"].items()
        for method, op in methods.items()
        if method != "get"
    }
    open_to_visitors = {
        ("post", "/inspections"),
        ("post", "/inspections/{inspection_id}/retry"),
        ("post", "/batches"),
        ("post", "/inspections/{inspection_id}/heatmap"),  # local, once per board
        ("post", "/warmup"),  # loads the models once; changes no data
    }
    admin_only = {
        ("patch", "/product-lines/{product_line_id}"),
        ("post", "/product-lines/{product_line_id}/references"),
        ("delete", "/product-lines/{product_line_id}/references/{reference_id}"),
        ("post", "/inspections/{inspection_id}/review"),
    }
    assert writes == open_to_visitors | admin_only


def test_limits_per_address_and_for_everybody(client, send, vlm):
    assert client.get(f"{API}/access").json() == {
        "admin": False,
        "daily_limit": 2,
        "remaining_today": 2,
        "visitor_retention_days": 7,
    }
    assert [send("203.0.113.1").status_code for _ in range(3)] == [201, 201, 429]
    assert send("203.0.113.2").status_code == 201
    refused = send("203.0.113.3")
    assert refused.status_code == 429 and "all visitors" in refused.json()["detail"]
    assert len(vlm.calls) == 3
    # The administrator is not a visitor, and does not use up their boards.
    assert send(headers=ADMIN).status_code == 201
    assert client.get(f"{API}/access", headers=ADMIN).json()["admin"] is True


def test_a_refused_board_leaves_nothing_behind(client, send, sessions, settings):
    settings.visitors_daily_limit = 1
    send("203.0.113.1")
    assert send("203.0.113.2").status_code == 429
    with sessions() as session:
        assert session.scalar(select(func.count()).select_from(Inspection)) == 1
        # Not even its own counter: the shared limit was the one that refused it.
        assert sorted(session.scalars(select(DailyUsage.count))) == [1, 1]
    assert len(list((settings.storage_dir / "visitors").iterdir())) == 1


def test_a_forged_header_does_not_reset_the_limit(client, send):
    codes = [send(f"198.51.100.{n}, 203.0.113.1").status_code for n in range(3)]
    assert codes == [201, 201, 429]


def test_addresses_are_grouped_and_not_stored(settings, client, send, sessions):
    def key(address):
        return identify(address, settings).key

    assert key("2001:db8:1:2::1") == key("2001:db8:1:2:ffff::9") != key("2001:db8:1:3::1")
    assert key("::ffff:203.0.113.1") == key("203.0.113.1")
    send("203.0.113.1")
    with sessions() as session:
        assert not any("203" in k and "." in k for k in session.scalars(select(DailyUsage.key)))


def test_a_retry_counts(client, send, vlm):
    vlm.error = TimeoutError("no answer")
    board = send().json()["id"]
    header = {"X-Forwarded-For": "203.0.113.1"}
    assert client.post(f"{API}/inspections/{board}/retry", headers=header).status_code == 200
    vlm.error = None
    assert client.post(f"{API}/inspections/{board}/retry", headers=header).status_code == 429
    # The refused retry did not leave the board as if it were running.
    assert client.get(f"{API}/inspections/{board}").json()["status"] == "failed"
    assert client.post(f"{API}/inspections/{board}/retry", headers=ADMIN).status_code == 200


def test_visitors_do_not_see_internal_errors(client, send, vlm):
    vlm.error = RuntimeError("account 123 reached its spend limit")
    visitor, admin = send().json(), send(headers=ADMIN).json()
    assert visitor["status"] == admin["status"] == "failed"
    assert "account" not in visitor["error"] and "not available" in visitor["error"]
    assert "account 123" in admin["error"]


def test_batches_fit_in_the_limit(client, send, vlm):
    body = {"product_line_id": "pcb1", "name": "x", "expected_boards": 3}
    header = {"X-Forwarded-For": "203.0.113.1"}
    assert client.post(f"{API}/batches", json=body, headers=header).status_code == 429
    body["expected_boards"] = 2
    batch = client.post(f"{API}/batches", json=body, headers=header).json()
    assert batch["source"] == "visitor"
    assert send(batch_id=batch["id"], board_ref="a").status_code == 201
    # The same finished board again costs nothing.
    assert send(batch_id=batch["id"], board_ref="a").status_code == 200
    assert client.get(f"{API}/access", headers=header).json()["remaining_today"] == 1
    assert client.get(f"{API}/batches").json()["total"] == 0
    body["expected_boards"] = 1
    codes = [client.post(f"{API}/batches", json=body, headers=header).status_code for _ in "ab"]
    assert codes == [201, 429]


def test_expired_visitor_boards_are_deleted(client, send, vlm, sessions, storage):
    vlm.verdict = Verdict.DEFECT
    batch = client.post(
        f"{API}/batches", json={"product_line_id": "pcb1", "name": "x", "expected_boards": 1}
    ).json()["id"]
    old = send(batch_id=batch, board_ref="a").json()["id"]
    review(client, old, verdict="ok")  # refused, but the next one is not
    client.post(
        f"{API}/inspections/{old}/review", json={"verdict": "ok", "operator": "x"}, headers=ADMIN
    )
    kept = send(headers=ADMIN).json()["id"]
    with sessions() as session:
        past = now() - timedelta(days=8)
        session.execute(update(Inspection).values(created_at=past))
        session.execute(update(Batch).values(created_at=past))
        session.commit()
        key = session.get(Inspection, uuid.UUID(old)).image_key
    assert storage.get(key)

    recent = send("203.0.113.9").json()["id"]
    listed = client.get(f"{API}/inspections", headers=ADMIN).json()["items"]
    assert {i["id"] for i in listed} == {kept, recent}
    assert client.get(f"{API}/inspections/{old}").status_code == 404
    assert client.get(f"{API}/batches/{batch}").status_code == 404
    for name in (key, key.replace("image.png", "heatmap.png")):
        with pytest.raises(FileNotFoundError):
            storage.get(name)


def test_without_the_public_demo_nothing_is_limited(client, send, settings):
    settings.public_demo = False
    assert [send().status_code for _ in range(4)] == [201] * 4
    assert client.get(f"{API}/access").json()["admin"] is True
    assert new_batch(client)
