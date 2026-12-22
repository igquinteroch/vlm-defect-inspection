"""Choose which trained coreset version the app, the evals and the published models use.

Copies models/<category>/coreset_<ratio>/ to models/<category>/, replacing the previous choice.
The trained versions are kept, so the choice can be changed at any time.

Usage:
    python scripts/select_model.py --coreset-ratio 0.01
"""

import argparse
import shutil
from pathlib import Path

from inspector.datasets import MODEL_FILES, VISA_PCBS, variant_name


def select_model(models_dir: Path, categories: list[str], coreset_ratio: float) -> None:
    variant = variant_name(coreset_ratio)
    folders = [Path(models_dir) / category / variant for category in categories]
    sources = [folder / name for folder in folders for name in MODEL_FILES]
    missing = [str(p) for p in sources if not p.is_file()]
    if missing:  # check first, so categories never end up on different versions
        raise FileNotFoundError(f"Missing {missing}. Run scripts/train_patchcore.py first.")
    for source in sources:
        shutil.copy2(source, source.parent.parent / source.name)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--coreset-ratio", type=float, required=True)
    parser.add_argument("--categories", nargs="+", default=list(VISA_PCBS))
    parser.add_argument("--models-dir", type=Path, default=Path("models"))
    args = parser.parse_args(argv)
    select_model(args.models_dir, args.categories, args.coreset_ratio)
    print(f"{', '.join(args.categories)}: now using {variant_name(args.coreset_ratio)}")


if __name__ == "__main__":
    main()
