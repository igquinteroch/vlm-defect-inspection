import os

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from inspector.anomaly.mock import MockDetector
from inspector.api.deps import get_inspector
from inspector.api.main import app
from inspector.config import Settings, get_settings
from inspector.db.models import Base
from inspector.db.seed import seed
from inspector.db.session import get_sessions, make_engine, make_sessions
from inspector.pipeline import InspectionPipeline
from inspector.schemas import Severity, Verdict, VLMFinding, VLMResult, VLMUsage
from inspector.services.inspections import BoardInspector
from inspector.storage.local import LocalStorage
from inspector.vlm.mock import MockVLM


@pytest.fixture
def settings(tmp_path) -> Settings:
    return Settings(
        _env_file=None,
        anomaly_backend="mock",
        vlm_backend="mock",
        reference_images_dir=tmp_path / "refs",
        anomaly_threshold=0.5,
        heatmap_peak_fraction=0.9,
        storage_dir=tmp_path / "storage",
        timezone="America/Mexico_City",
    )


@pytest.fixture
def pipeline(settings) -> InspectionPipeline:
    return InspectionPipeline(MockDetector(), MockVLM(), settings)


@pytest.fixture
def clean_image() -> Image.Image:
    """Uniform bright image: the mock detector should not flag it."""
    return Image.new("RGB", (128, 128), (230, 230, 230))


@pytest.fixture
def defect_image() -> Image.Image:
    """Mostly dark image with a darker square: the mock detector flags the square."""
    arr = np.full((128, 128, 3), 60, dtype=np.uint8)
    arr[40:70, 50:90] = 0
    return Image.fromarray(arr)


class FakeVLM:
    """Answers what the test says and remembers what it was asked."""

    def __init__(self):
        self.verdict = Verdict.OK
        self.defect_type = "melt"
        self.error: Exception | None = None
        self.calls = []

    def inspect(self, images, prompt, defect_types, shared_images=0) -> VLMResult:
        self.calls.append((images, prompt, defect_types, shared_images))
        if self.error:
            raise self.error
        is_defect = self.verdict == Verdict.DEFECT
        finding = VLMFinding(
            verdict=self.verdict,
            defect_type=self.defect_type if is_defect else None,
            location="header" if is_defect else None,
            severity=Severity.HIGH if is_defect else Severity.NONE,
            description="Looks melted." if is_defect else "Looks good.",
            confidence=0.9,
        )
        usage = VLMUsage(model="claude-sonnet-5-6", input_tokens=100, cost_usd=0.01)
        return VLMResult(finding=finding, usage=usage)


@pytest.fixture
def vlm() -> FakeVLM:
    return FakeVLM()


DATABASES = ["sqlite://"]
if url := os.environ.get("TEST_DATABASE_URL"):  # emptied before each test: never a real one
    assert "test" in url.rsplit("/", 1)[-1], "TEST_DATABASE_URL must name a test database"
    DATABASES.append(url)


@pytest.fixture(params=DATABASES, ids=lambda url: url.split(":")[0].split("+")[0])
def sessions(request):
    engine = make_engine(request.param)
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield make_sessions(engine)
    Base.metadata.drop_all(engine)
    engine.dispose()


@pytest.fixture
def storage(settings) -> LocalStorage:
    return LocalStorage(settings.storage_dir)


@pytest.fixture
def client(sessions, storage, settings, vlm):
    """The real API with the four PCB lines, a fake VLM and the mock detector."""
    with sessions() as session:
        seed(session, storage, settings)
    inspector = BoardInspector(settings, storage, MockDetector(), lambda model: vlm)
    app.dependency_overrides |= {
        get_sessions: lambda: sessions,
        get_settings: lambda: settings,
        get_inspector: lambda: inspector,
    }
    yield TestClient(app)
    app.dependency_overrides.clear()
