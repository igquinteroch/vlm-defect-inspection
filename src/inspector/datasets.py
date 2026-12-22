"""Dataset layouts, defect labels and the calibration/evaluation split.

Light on purpose (standard library only): shared by training, reference selection and evals, so
all three agree on which images exist, what is wrong with them and which ones are held out.

Two layouts are supported:

- ``visa``: ``<data>/visa_pytorch/<category>/{train/good,test/good,test/bad}`` as produced by
  anomalib, next to the raw download. Defect types are not folder names; they come from
  ``<data>/<category>/image_anno.csv`` and an image can have several ("missing,dirt").
- ``mvtec``: ``<data>/<category>/{train/good,test/good,test/<defect_type>}``.
"""

import argparse
import csv
import json
import random
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

DATASETS = ("visa", "mvtec")
DEFAULT_ROOTS = {"visa": Path("data/visa"), "mvtec": Path("data/mvtec_ad")}
VISA_PCBS = ("pcb1", "pcb2", "pcb3", "pcb4")

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".bmp"}  # compared in lower case: VisA uses .JPG

CALIBRATION_FILE = "calibration_split.json"
CALIBRATION_RATIO = 0.3
CALIBRATION_SEED = 42

MODEL_FILES = ("model.pt", "metrics.json", CALIBRATION_FILE)


@dataclass(frozen=True)
class LabeledImage:
    path: Path
    key: str  # path relative to the category folder, e.g. "test/bad/007.JPG"
    defect_types: tuple[str, ...]  # empty for good parts

    @property
    def is_defect(self) -> bool:
        return bool(self.defect_types)


# --- command line -------------------------------------------------------------------------


def add_dataset_args(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--dataset", choices=DATASETS, default="visa")
    parser.add_argument("--data", type=Path, help="dataset root (default: data/visa)")
    parser.add_argument("--categories", nargs="+", help="default for visa: pcb1 pcb2 pcb3 pcb4")


def resolve_dataset_args(parser: argparse.ArgumentParser, args: argparse.Namespace) -> None:
    """Fill in the per-dataset defaults that argparse cannot express."""
    args.data = args.data or DEFAULT_ROOTS[args.dataset]
    if not args.categories:
        if args.dataset != "visa":
            parser.error("--categories is required unless --dataset is visa")
        args.categories = list(VISA_PCBS)


def variant_name(coreset_ratio: float) -> str:
    """Folder under models/<category>/ for one coreset ratio, e.g. "coreset_0.01"."""
    return f"coreset_{coreset_ratio:g}"


# --- layouts ------------------------------------------------------------------------------


def category_dir(data_dir: Path, category: str, dataset: str = "visa") -> Path:
    if dataset not in DATASETS:
        raise ValueError(f"Unknown dataset '{dataset}', expected one of {DATASETS}")
    root = Path(data_dir)
    return root / "visa_pytorch" / category if dataset == "visa" else root / category


def _images_in(folder: Path) -> list[Path]:
    if not folder.is_dir():
        raise FileNotFoundError(f"Missing {folder}")
    return sorted(p for p in folder.iterdir() if p.suffix.lower() in IMAGE_EXTENSIONS)


def list_train_good(data_dir: Path, category: str, dataset: str = "visa") -> list[Path]:
    """Good training images: the only valid source for few-shot references."""
    return _images_in(category_dir(data_dir, category, dataset) / "train" / "good")


def list_test_images(data_dir: Path, category: str, dataset: str = "visa") -> list[LabeledImage]:
    root = category_dir(data_dir, category, dataset)
    test_dir = root / "test"
    if not test_dir.is_dir():
        raise FileNotFoundError(f"Missing {test_dir}")
    visa_types = load_visa_defect_types(data_dir, category) if dataset == "visa" else {}

    images = []
    for folder in sorted(p for p in test_dir.iterdir() if p.is_dir()):
        for path in _images_in(folder):
            if folder.name == "good":
                types: tuple[str, ...] = ()
            elif dataset == "visa":
                if path.name not in visa_types:
                    raise ValueError(f"[{category}] {path.name} has no defect type in the CSV")
                types = visa_types[path.name]
            else:
                types = (folder.name,)
            images.append(LabeledImage(path, path.relative_to(root).as_posix(), types))
    return images


def load_visa_defect_types(data_dir: Path, category: str) -> dict[str, tuple[str, ...]]:
    """Map anomalous image file name -> defect types, from VisA's own annotation CSV."""
    path = Path(data_dir) / category / "image_anno.csv"
    if not path.is_file():
        raise FileNotFoundError(f"Missing {path}: keep the raw VisA folders next to visa_pytorch/")
    types = {}
    with path.open(newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            labels = tuple(t.strip() for t in row["label"].split(",") if t.strip())
            if labels != ("normal",):
                types[Path(row["image"]).name] = labels
    return types


def check_visa_split(data_dir: Path, category: str) -> None:
    """Fail if visa_pytorch/<category> does not match the official split.

    anomalib treats an existing folder as complete, so an interrupted conversion would otherwise
    train on part of the data without any warning.
    """
    split_csv = Path(data_dir) / "split_csv" / "1cls.csv"
    expected = set()
    with split_csv.open(newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            if row["object"] == category:
                label = "good" if row["label"] == "normal" else "bad"
                expected.add((row["split"], label, Path(row["image"]).name))
    root = category_dir(data_dir, category, "visa")
    found = {
        (split, label, p.name)
        for split, label in (("train", "good"), ("test", "good"), ("test", "bad"))
        for p in _images_in(root / split / label)
    }
    if not expected or found != expected:
        raise RuntimeError(
            f"[{category}] {root} does not match {split_csv}: {len(expected - found)} missing, "
            f"{len(found - expected)} unexpected. Delete visa_pytorch/ and convert again."
        )


# --- calibration split --------------------------------------------------------------------


def stratified_calibration_keys(
    images: Sequence[LabeledImage],
    ratio: float = CALIBRATION_RATIO,
    seed: int = CALIBRATION_SEED,
) -> list[str]:
    """Pick the test images reserved for calibration, stratified by defect type.

    Good images are sampled at random. Defects use iterative stratification (Sechidis et al.,
    2011): stratifying on exact label combinations is impossible because many pcb4 combinations
    appear once, so each defect *type* is balanced instead, rarest first.
    """
    if not 0 < ratio < 1:
        raise ValueError(f"ratio must be between 0 and 1, got {ratio}")
    rng = random.Random(seed)
    good = sorted(i.key for i in images if not i.is_defect)
    chosen = rng.sample(good, round(ratio * len(good)))

    remaining = {i.key: i.defect_types for i in sorted(images, key=lambda i: i.key) if i.is_defect}
    order = list(remaining)
    rng.shuffle(order)

    # Fold 0 is calibration, fold 1 is evaluation.
    n_calibration = round(ratio * len(remaining))
    room = [n_calibration, len(remaining) - n_calibration]
    totals = Counter(t for types in remaining.values() for t in types)
    wanted = {t: [n * ratio, n * (1 - ratio)] for t, n in totals.items()}

    while remaining:
        counts = Counter(t for types in remaining.values() for t in types)
        rarest = min(counts, key=lambda t: (counts[t], t))
        for key in [k for k in order if rarest in remaining.get(k, ())]:
            open_folds = [f for f in (0, 1) if room[f] > 0]
            fold = max(open_folds, key=lambda f: (wanted[rarest][f], room[f]))
            room[fold] -= 1
            for t in remaining.pop(key):
                wanted[t][fold] -= 1
            if fold == 0:
                chosen.append(key)
    return sorted(chosen)


def _count_types(images: Sequence[LabeledImage]) -> dict[str, int]:
    counts = Counter(t for i in images for t in (i.defect_types or ("good",)))
    return dict(sorted(counts.items()))


def write_calibration_split(
    path: Path,
    images: Sequence[LabeledImage],
    *,
    dataset: str,
    category: str,
    ratio: float = CALIBRATION_RATIO,
    seed: int = CALIBRATION_SEED,
) -> list[str]:
    keys = stratified_calibration_keys(images, ratio, seed)
    held_out = set(keys)
    payload = {
        "dataset": dataset,
        "category": category,
        "seed": seed,
        "ratio": ratio,
        # Per-type counts add up to more than the images when some have several defect types.
        "calibration_counts": _count_types([i for i in images if i.key in held_out]),
        "evaluation_counts": _count_types([i for i in images if i.key not in held_out]),
        "calibration_files": keys,
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2) + "\n")
    return keys


def split_test_images(
    images: Sequence[LabeledImage], models_dir: Path, category: str, dataset: str = "visa"
) -> tuple[list[LabeledImage], list[LabeledImage]]:
    """Return (calibration, evaluation) using the split saved next to the trained model.

    Raises instead of falling back to the full test set: scoring calibration images would
    silently inflate the results.
    """
    path = Path(models_dir) / category / CALIBRATION_FILE
    if not path.is_file():
        raise FileNotFoundError(
            f"Missing {path}. Train with scripts/train_patchcore.py and pick a version with "
            "scripts/select_model.py. This file must travel with the model, so evals can exclude "
            "the calibration images."
        )
    saved = json.loads(path.read_text())
    if (saved["dataset"], saved["category"]) != (dataset, category):
        raise ValueError(
            f"{path} is for {saved['dataset']}/{saved['category']}, not {dataset}/{category}"
        )
    keys = set(saved["calibration_files"])
    unknown = keys - {i.key for i in images}
    if not keys or unknown:
        raise ValueError(f"{path} does not match the test set ({len(unknown)} unknown files)")
    return [i for i in images if i.key in keys], [i for i in images if i.key not in keys]
