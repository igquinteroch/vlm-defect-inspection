"""Migrations, seed, storage and frozen prompts."""

import hashlib
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import inspect, text

from inspector.db.migrate import migrate
from inspector.db.models import Base, ProductLine
from inspector.db.seed import seed
from inspector.db.session import make_engine
from inspector.lines import LineConfig, with_other
from inspector.storage.gcs import GCSStorage
from inspector.vlm import prompts

FROZEN = json.loads(Path(__file__).with_name("frozen_prompts.json").read_text())


def test_migrations_build_the_models(sessions, tmp_path):
    """On every database the tests run on: a fresh one, or the emptied Postgres."""
    engine = sessions.kw["bind"]
    if engine.dialect.name == "sqlite":
        url = f"sqlite:///{tmp_path / 'fresh.db'}"
    else:
        url = engine.url.render_as_string(hide_password=False)
        Base.metadata.drop_all(engine)
    fresh = make_engine(url)
    try:
        migrate(url)
        migrate(url)  # running it again does nothing
        with fresh.connect() as connection:
            assert compare_metadata(MigrationContext.configure(connection), Base.metadata) == []
        assert set(inspect(fresh).get_table_names()) == {*Base.metadata.tables, "alembic_version"}
    finally:
        with fresh.begin() as connection:
            connection.execute(text("DROP TABLE IF EXISTS alembic_version"))
        fresh.dispose()


def test_neon_urls_use_the_installed_driver():
    assert make_engine("postgresql://u:p@host/db").url.drivername == "postgresql+psycopg"


def test_seed_reproduces_the_evaluated_prompts(sessions, storage, settings):
    with sessions() as session:
        seed(session, storage, settings)
        for category, expected in FROZEN.items():
            line = session.get(ProductLine, category)
            config = LineConfig(
                id=line.id,
                threshold=line.anomaly_threshold,
                defect_types=with_other({t.id: t.description for t in line.defect_types}),
                good_board=line.good_board,
            )
            built = {
                "vlm_only": prompts.vlm_only_prompt(config),
                "vlm_fewshot": prompts.fewshot_prompt(config),
                "hybrid": prompts.hybrid_prompt(config, 0.5),
            }
            hashes = {k: hashlib.sha256(v.encode()).hexdigest() for k, v in built.items()}
            assert hashes == expected, f"{category}: published results no longer apply"


def test_seed_twice_keeps_changes(sessions, storage, settings):
    folder = settings.reference_images_dir / "pcb1"
    folder.mkdir(parents=True)
    (folder / "a.JPG").write_bytes(b"photo")
    with sessions() as session:
        assert seed(session, storage, settings) == ["pcb2", "pcb3", "pcb4"]
        session.get(ProductLine, "pcb1").mode = "hybrid"
        session.commit()
        seed(session, storage, settings)
        line = session.get(ProductLine, "pcb1")
        assert line.mode == "hybrid" and len(line.references) == 1
        assert storage.get(line.references[0].image_key) == b"photo"


def test_local_storage(storage):
    storage.put("a/b.jpg", b"x", "image/jpeg")
    assert storage.get("a/b.jpg") == b"x"
    storage.delete("a/b.jpg")
    storage.delete("a/b.jpg")
    with pytest.raises(FileNotFoundError):
        storage.get("a/b.jpg")
    with pytest.raises(ValueError):
        storage.put("../outside.jpg", b"x", "image/jpeg")


def test_gcs_storage_with_a_fake_client(monkeypatch):
    class NotFound(Exception):
        pass

    files = {}

    def blob(key):
        def download():
            if key not in files:
                raise NotFound
            return files[key][0]

        def delete():
            if files.pop(key, None) is None:
                raise NotFound

        return SimpleNamespace(
            upload_from_string=lambda data, content_type: files.update({key: (data, content_type)}),
            download_as_bytes=download,
            delete=delete,
        )

    client = SimpleNamespace(bucket=lambda name: SimpleNamespace(blob=blob))
    storage = SimpleNamespace(Client=lambda: client)
    monkeypatch.setitem(sys.modules, "google", SimpleNamespace())
    monkeypatch.setitem(sys.modules, "google.cloud", SimpleNamespace(storage=storage))
    monkeypatch.setitem(sys.modules, "google.cloud.exceptions", SimpleNamespace(NotFound=NotFound))

    gcs = GCSStorage("bucket")
    gcs.put("a.jpg", b"x", "image/jpeg")
    assert files == {"a.jpg": (b"x", "image/jpeg")} and gcs.get("a.jpg") == b"x"
    gcs.delete("a.jpg")
    gcs.delete("a.jpg")
    with pytest.raises(FileNotFoundError):
        gcs.get("a.jpg")
