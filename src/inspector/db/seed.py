"""Create the four PCB product lines with the configuration evaluated in Phase 2.

    python -m inspector.db.seed

Lines that already exist are left as they are, so running it again never undoes a change. Reference
images are copied from INSPECTOR_REFERENCE_IMAGES_DIR into the image storage when a line has none.
"""

import json
import uuid

from sqlalchemy.orm import Session

from inspector.catalog import DEFECT_CATALOG, GOOD_BOARD
from inspector.config import Settings, get_settings
from inspector.datasets import IMAGE_EXTENSIONS
from inspector.db.models import DefectType, ProductLine, ReferenceImage
from inspector.db.session import get_sessions
from inspector.schemas import Mode
from inspector.storage import ImageStorage, build_storage
from inspector.thresholds import THRESHOLDS_FILE

DEFAULT_MODE = Mode.VLM_FEWSHOT  # docs/decisions.md #20
EVALUATED_MODEL = "claude-sonnet-5-6"
REFERENCES_PER_LINE = 2


def seed(session: Session, storage: ImageStorage, settings: Settings) -> list[str]:
    """Returns the ids of the lines that have no reference images."""
    thresholds = json.loads(THRESHOLDS_FILE.read_text())["categories"]
    without_references = []
    for category, catalog in DEFECT_CATALOG.items():
        line = session.get(ProductLine, category)
        if line is None:
            line = ProductLine(
                id=category,
                name=category.upper(),
                mode=DEFAULT_MODE,
                anomaly_threshold=thresholds[category]["threshold"],
                vlm_model=EVALUATED_MODEL,
                good_board=GOOD_BOARD[category],
                defect_types=[
                    DefectType(id=name, description=text, position=i)
                    for i, (name, text) in enumerate(catalog.items())
                ],
            )
            session.add(line)
        if not line.references:
            _copy_references(line, storage, settings)
        if not line.references:
            without_references.append(category)
    session.commit()
    return without_references


def _copy_references(line: ProductLine, storage: ImageStorage, settings: Settings) -> None:
    folder = settings.reference_images_dir / line.id
    if not folder.is_dir():
        return
    paths = sorted(p for p in folder.iterdir() if p.suffix.lower() in IMAGE_EXTENSIONS)
    for position, path in enumerate(paths[:REFERENCES_PER_LINE]):
        reference = ReferenceImage(id=uuid.uuid4(), position=position, image_key="")
        reference.image_key = f"references/{line.id}/{reference.id}{path.suffix.lower()}"
        storage.put(reference.image_key, path.read_bytes(), "image/jpeg")
        line.references.append(reference)


if __name__ == "__main__":
    settings = get_settings()
    with get_sessions()() as session:
        missing = seed(session, build_storage(settings), settings)
    print("Product lines ready")
    if missing:
        print(f"Without reference images: {', '.join(missing)}. See scripts/make_references.py")
