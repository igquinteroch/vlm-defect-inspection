import io

import pytest
from fastapi.testclient import TestClient

from inspector.api.main import app, get_pipeline


@pytest.fixture
def client(pipeline):
    app.dependency_overrides[get_pipeline] = lambda: pipeline
    yield TestClient(app)
    app.dependency_overrides.clear()


def png_bytes(image) -> bytes:
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()


def test_health(client):
    assert client.get("/health").json()["status"] == "ok"


def test_inspect_returns_report(client, defect_image):
    response = client.post(
        "/inspect",
        files={"image": ("part.png", png_bytes(defect_image), "image/png")},
        data={"category": "screw", "mode": "hybrid"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["verdict"] == "defect"
    assert body["bbox"] is not None


def test_rejects_non_image(client):
    response = client.post(
        "/inspect",
        files={"image": ("notes.txt", b"hello", "text/plain")},
        data={"category": "screw"},
    )
    assert response.status_code == 415


def test_rejects_unknown_mode(client, clean_image):
    response = client.post(
        "/inspect",
        files={"image": ("part.png", png_bytes(clean_image), "image/png")},
        data={"category": "screw", "mode": "magic"},
    )
    assert response.status_code == 422
