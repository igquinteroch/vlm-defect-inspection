"""Copy k good training images per category into data/references/ for few-shot prompting.

References come only from train/good, never from the test split, so few-shot results are not
helped by images that are also being scored.

Usage:
    python scripts/make_references.py                  # VisA pcb1-pcb4 from data/visa
    python scripts/make_references.py --dataset mvtec --data data/mvtec_ad --categories screw
"""

import argparse
import random
import shutil
from pathlib import Path

from inspector.datasets import add_dataset_args, list_train_good, resolve_dataset_args


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser()
    add_dataset_args(parser)
    parser.add_argument("--k", type=int, default=2)
    parser.add_argument("--out", type=Path, default=Path("data/references"))
    parser.add_argument("--seed", type=int, default=0)
    args = parser.parse_args(argv)
    resolve_dataset_args(parser, args)

    for category in args.categories:
        good = list_train_good(args.data, category, args.dataset)
        if len(good) < args.k:
            raise RuntimeError(f"[{category}] found {len(good)} train/good images, need {args.k}")
        dest = args.out / category
        dest.mkdir(parents=True, exist_ok=True)
        for p in random.Random(args.seed).sample(good, args.k):
            shutil.copy(p, dest / p.name)
        print(f"[{category}] {args.k} reference(s) -> {dest}")


if __name__ == "__main__":
    main()
