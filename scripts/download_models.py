"""Download the published PatchCore models from the Hugging Face Hub to models/<category>/.

The repo holds the version chosen in docs/decisions.md #12, already in the layout the app and the
evals load, so scripts/select_model.py is not needed afterwards. It replaces the files in
models/<category>/ and leaves any models/<category>/coreset_<ratio>/ folder alone.

Usage:
    pip install -e ".[anomaly]"
    python scripts/download_models.py --repo-id <hf-user>/patchcore-visa-pcb

A public repo needs no token. Loading the models later runs pickled code (TRUST_REMOTE_CODE=1), so
only download from a repo you control; --revision <commit> pins the exact files.
"""

import argparse
import json
import shutil
from pathlib import Path

from inspector.datasets import MODEL_FILES, VISA_PCBS


def download_models(
    repo_id: str, models_dir: Path, categories: list[str], revision: str | None = None
) -> dict[str, dict]:
    """Returns each category's metrics.json."""
    from huggingface_hub import snapshot_download  # lazy: optional dependency

    names = [f"{category}/{name}" for category in categories for name in MODEL_FILES]
    # Goes to the Hub cache first: interrupted downloads resume, and nothing below runs until all
    # files are complete.
    snapshot = Path(snapshot_download(repo_id, revision=revision, allow_patterns=names))

    # Check everything before copying, so categories never end up on different versions.
    missing = [name for name in names if not (snapshot / name).is_file()]
    if missing:
        raise FileNotFoundError(f"{repo_id} does not have {missing}")
    metrics = {c: json.loads((snapshot / c / "metrics.json").read_text()) for c in categories}
    ratios = {c: m["coreset_ratio"] for c, m in metrics.items()}
    if len(set(ratios.values())) > 1:
        raise ValueError(f"{repo_id} mixes different coreset ratios: {ratios}")

    for name in names:
        target = Path(models_dir) / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(snapshot / name, target)
    return metrics


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo-id", required=True, help="<hf-user>/patchcore-visa-pcb")
    parser.add_argument("--revision", default=None, help="branch, tag or commit (default: main)")
    parser.add_argument("--categories", nargs="+", default=list(VISA_PCBS))
    parser.add_argument("--models-dir", type=Path, default=Path("models"))
    args = parser.parse_args(argv)
    metrics = download_models(args.repo_id, args.models_dir, args.categories, args.revision)
    for category, values in metrics.items():
        print(f"{args.models_dir / category}: {values}")


if __name__ == "__main__":
    main()
