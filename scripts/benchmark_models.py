"""Compare trained coreset versions: AUROC, file size, RAM and CPU latency per image.

Usage (needs the `anomaly` extra, the dataset and the trained models):
    TRUST_REMOTE_CODE=1 python scripts/benchmark_models.py --coreset-ratios 0.1 0.01

Each model runs in a fresh process with the GPU hidden, through the same PatchCoreDetector the API
uses, on full-size calibration images. Reported per model:

- RAM: peak memory of the whole process, including Python, torch and loading the file. The "all"
  rows are measured too, with every category loaded in one process as the API would have them.
- Latency: median per image after one warm-up call. It covers the detector only, not the VLM.

Latency depends on the CPU, so use it to compare versions; measure again on Cloud Run for absolute
numbers. Writes models/benchmark.json and models/benchmark.md.
"""

import argparse
import json
import os
import resource
import statistics
import subprocess
import sys
import time
from pathlib import Path

from inspector.datasets import (
    CALIBRATION_FILE,
    add_dataset_args,
    category_dir,
    resolve_dataset_args,
    variant_name,
)

COLUMNS = {
    "category": "Category",
    "coreset_ratio": "Coreset",
    "calibration_image_AUROC": "Image AUROC (calibration)",
    "calibration_pixel_AUROC": "Pixel AUROC (calibration)",
    "image_AUROC": "Image AUROC (full test)",
    "pixel_AUROC": "Pixel AUROC (full test)",
    "size_mb": "model.pt (MB)",
    "ram_mb": "Peak RAM (MB)",
    "latency_ms": "CPU latency (ms/image)",
}


def peak_ram_mb() -> float:
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return peak / 2**20 if sys.platform == "darwin" else peak / 2**10  # bytes on macOS, else KB


def measure(variant_dirs: list[Path], images: list[str], threads: int) -> dict[str, float]:
    """Load the given models together and time them. Needs its own process: peak RAM never drops."""
    import torch
    from PIL import Image

    from inspector.anomaly.patchcore import PatchCoreDetector

    torch.set_num_threads(threads)
    loaded = [Image.open(p).convert("RGB") for p in images]

    latencies, detectors = [], []
    for variant_dir in variant_dirs:
        detector = PatchCoreDetector(variant_dir.parent)
        detectors.append(detector)  # keep every model in memory
        detector.predict(loaded[0], variant_dir.name)  # loads the model and warms up
        for image in loaded:
            start = time.perf_counter()
            detector.predict(image, variant_dir.name)
            latencies.append((time.perf_counter() - start) * 1000)
    return {"ram_mb": peak_ram_mb(), "latency_ms": statistics.median(latencies)}


def measure_in_subprocess(
    variant_dirs: list[Path], images: list[Path], threads: int
) -> dict[str, float]:
    env = {**os.environ, "CUDA_VISIBLE_DEVICES": "", "OMP_NUM_THREADS": str(threads)}
    job = {"variant_dirs": variant_dirs, "images": images, "threads": threads}
    run = subprocess.run(
        [sys.executable, __file__, "--worker", json.dumps(job, default=str)],
        env=env,
        stdout=subprocess.PIPE,
        text=True,
        check=True,
    )
    return json.loads(run.stdout.splitlines()[-1])


def summarize_ratio(rows: list[dict], ram_mb: float) -> dict:
    """One row for all categories at a given ratio; `ram_mb` is measured with all of them loaded."""
    averaged = [k for k in COLUMNS if k.endswith("AUROC")] + ["latency_ms"]
    return {
        "category": f"all ({len(rows)})",
        "coreset_ratio": rows[0]["coreset_ratio"],
        **{k: statistics.fmean(r[k] for r in rows) for k in averaged},
        "size_mb": sum(r["size_mb"] for r in rows),
        "ram_mb": ram_mb,
    }


def to_markdown(rows: list[dict]) -> str:
    def cell(key: str, value) -> str:
        if key.endswith("AUROC"):
            return f"{value:.4f}"
        return f"{value:.0f}" if key.endswith(("_mb", "_ms")) else str(value)

    lines = ["| " + " | ".join(COLUMNS.values()) + " |", "|" + "---|" * len(COLUMNS)]
    lines += ["| " + " | ".join(cell(k, r[k]) for k in COLUMNS) + " |" for r in rows]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser()
    add_dataset_args(parser)
    parser.add_argument("--models-dir", type=Path, default=Path("models"))
    parser.add_argument("--coreset-ratios", nargs="+", type=float, default=[0.1, 0.01])
    parser.add_argument("--images", type=int, default=10, help="images timed per model")
    parser.add_argument("--threads", type=int, default=2, help="CPU threads, like the server's")
    args = parser.parse_args(argv)
    resolve_dataset_args(parser, args)

    rows, totals = [], []
    for ratio in args.coreset_ratios:
        group, variant_dirs = [], []
        for category in args.categories:
            variant_dir = args.models_dir / category / variant_name(ratio)
            split = json.loads((variant_dir / CALIBRATION_FILE).read_text())
            root = category_dir(args.data, category, args.dataset)
            images = [root / key for key in split["calibration_files"][: args.images]]
            measured = measure_in_subprocess([variant_dir], images, args.threads)
            group.append(
                {
                    "category": category,
                    **json.loads((variant_dir / "metrics.json").read_text()),
                    "size_mb": (variant_dir / "model.pt").stat().st_size / 2**20,
                    **measured,
                }
            )
            variant_dirs.append(variant_dir)
            print(f"[{category}] {variant_dir.name}: {measured['latency_ms']:.0f} ms/image")
        together = measure_in_subprocess(variant_dirs, images[:1], args.threads)
        totals.append(summarize_ratio(group, together["ram_mb"]))
        rows += group

    rows += totals
    table = to_markdown(rows)
    (args.models_dir / "benchmark.json").write_text(json.dumps(rows, indent=2) + "\n")
    (args.models_dir / "benchmark.md").write_text(table)
    print(f"\nCPU threads: {args.threads}\n\n{table}")


if __name__ == "__main__":
    if sys.argv[1:2] == ["--worker"]:
        job = json.loads(sys.argv[2])
        dirs = [Path(d) for d in job["variant_dirs"]]
        print(json.dumps(measure(dirs, job["images"], job["threads"])))
    else:
        main()
