"""Copy trained models to and from a backup folder (Google Drive in the Colab notebook).

A session can die in the middle of a copy, so files being present proves nothing. A manifest with
the file sizes is written last, and a backup only counts if every file matches it.
"""

import json
import shutil
from pathlib import Path

from inspector.datasets import MODEL_FILES

MANIFEST = "backup.json"


def has_model(folder: Path) -> bool:
    return all((Path(folder) / name).is_file() for name in MODEL_FILES)


def is_backed_up(backup: Path) -> bool:
    try:
        sizes = json.loads((Path(backup) / MANIFEST).read_text())
        return all((Path(backup) / name).stat().st_size == sizes[name] for name in MODEL_FILES)
    except (OSError, ValueError, KeyError, TypeError):  # missing, truncated or unreadable
        return False


def back_up(model: Path, backup: Path) -> None:
    model, backup = Path(model), Path(backup)
    if not has_model(model):
        raise FileNotFoundError(f"{model} is incomplete: training failed, see the output above")
    backup.mkdir(parents=True, exist_ok=True)
    (backup / MANIFEST).unlink(missing_ok=True)
    for name in MODEL_FILES:
        shutil.copyfile(model / name, backup / name)
    sizes = {name: (model / name).stat().st_size for name in MODEL_FILES}
    (backup / MANIFEST).write_text(json.dumps(sizes, indent=2) + "\n")
    if not is_backed_up(backup):
        raise OSError(f"The copy in {backup} does not match {model}")


def restore(backup: Path, model: Path) -> None:
    if not is_backed_up(backup):
        raise FileNotFoundError(f"No complete backup in {backup}")
    Path(model).mkdir(parents=True, exist_ok=True)
    for name in MODEL_FILES:
        shutil.copyfile(Path(backup) / name, Path(model) / name)
