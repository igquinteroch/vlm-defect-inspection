"""Copy k "good" training images per category into data/references/ for few-shot prompting.

Usage:
    python scripts/make_references.py --data data/mvtec_ad --categories screw carpet --k 2
"""

import argparse
import random
import shutil
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--categories", nargs="+", required=True)
    parser.add_argument("--k", type=int, default=2)
    parser.add_argument("--out", type=Path, default=Path("data/references"))
    parser.add_argument("--seed", type=int, default=0)
    args = parser.parse_args()

    for category in args.categories:
        good = sorted((args.data / category / "train" / "good").glob("*.png"))
        picks = random.Random(args.seed).sample(good, min(args.k, len(good)))
        dest = args.out / category
        dest.mkdir(parents=True, exist_ok=True)
        for p in picks:
            shutil.copy(p, dest / p.name)
        print(f"[{category}] {len(picks)} reference(s) -> {dest}")


if __name__ == "__main__":
    main()
