"""Loading the models before the first inspection: once, in the background, and calling nothing."""

import threading
import time

from fastapi.testclient import TestClient

from inspector.anomaly.mock import MockDetector
from inspector.api import main
from inspector.services.warmup import WarmUp
from tests.test_api import API


def wait_for(condition) -> None:
    deadline = time.monotonic() + 5
    while not condition():
        assert time.monotonic() < deadline, "it never happened"
        time.sleep(0.01)


def test_the_request_stays_open_until_the_models_are_ready(client, monkeypatch, vlm):
    release, loads = threading.Event(), []

    def slow(self):
        loads.append(1)
        assert release.wait(5)

    monkeypatch.setattr(MockDetector, "preload_all", slow)
    answers = []
    ask = [
        threading.Thread(target=lambda: answers.append(client.post(f"{API}/warmup").json()))
        for _ in range(2)
    ]
    for thread in ask:
        thread.start()
    wait_for(lambda: loads)
    assert client.get("/health").status_code == 200  # the API answers meanwhile
    assert answers == []
    release.set()
    for thread in ask:
        thread.join(5)
    assert [a["status"] for a in answers] == ["ready", "ready"]
    assert client.post(f"{API}/warmup").json()["status"] == "ready"
    assert loads == [1]
    assert vlm.calls == []


def test_a_failed_load_can_be_tried_again():
    results = [RuntimeError("no model"), None]

    def load():
        if error := results.pop(0):
            raise error

    warmup = WarmUp(load)
    warmup.start()
    wait_for(lambda: warmup.status == "failed")
    warmup.start()
    wait_for(lambda: warmup.status == "ready")


def test_it_does_not_wait_forever(client, monkeypatch):
    release = threading.Event()
    monkeypatch.setattr(MockDetector, "preload_all", lambda self: release.wait(5))
    monkeypatch.setattr("inspector.api.routes.warmup.MAX_WAIT_SECONDS", 0.3)
    assert client.post(f"{API}/warmup").json() == {"status": "loading", "seconds": None}
    release.set()


def test_starts_with_the_api_only_when_configured(settings, monkeypatch):
    started = threading.Event()
    release = threading.Event()

    def build():
        started.set()
        release.wait(5)  # a slow import must not delay the start
        raise RuntimeError("not configured")

    monkeypatch.setattr(main, "get_inspector", build)
    monkeypatch.setattr(main, "get_settings", lambda: settings)
    with TestClient(main.app) as api:
        assert api.get("/health").status_code == 200
    assert not started.is_set()

    settings.preload_on_start = True
    with TestClient(main.app) as api:
        assert started.wait(5)
        assert api.get("/health").status_code == 200
        release.set()
        assert api.get("/health").status_code == 200
