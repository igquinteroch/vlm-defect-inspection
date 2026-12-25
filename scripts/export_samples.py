"""Choose the sample boards of the web app and freeze them into web/.

    TRUST_REMOTE_CODE=1 python -m scripts.export_samples

They come from the evaluation run, with the replies it stored: nothing is inspected again. The rules
are in `choose` and in docs/decisions.md #37. The heatmaps come from the deployed models.

Written to web/public/samples/ (the original photos, as VisA publishes them, plus a small copy and a
heatmap of each) and web/src/demo/samples.json. See web/public/demo/ATTRIBUTION.md. Afterwards, run
`python -m scripts.translate_reports` if it says that translations are missing.
"""

import json
import random
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
from PIL import Image

from inspector.anomaly import build_detector
from inspector.api.schemas import InspectionOut
from inspector.config import get_settings
from inspector.images import render_heatmap
from inspector.pipeline import InspectionPipeline
from inspector.schemas import Verdict
from scripts.export_demo_snapshot import (
    DATA_DIR,
    ROOT,
    RUNS,
    keep_translations,
    to_webp,
    write_json,
)
from scripts.import_demo import to_inspection

FOLDER = ROOT / "web" / "public" / "samples"
MASKS = ROOT / "data" / "visa"
SEED = 42
THUMB = 320  # pixels: the gallery loads twelve at once

# One board per defect type, on a line that has it. pcb4 is the only one with the last four.
# `damage` is left out: its median board shows the same error as `burnt`, a wrong type.
DEFECTS = [
    ("pcb1", "bent"),  # the first one is the example that is already open
    ("pcb2", "melt"),
    ("pcb2", "missing"),
    ("pcb3", "scratch"),
    ("pcb4", "burnt"),
    ("pcb4", "extra"),
    ("pcb4", "wrong place"),
    ("pcb4", "dirt"),
]
GOOD_LINES = ["pcb1", "pcb2"]
FALSE_ALARM_LINE = "pcb3"


def mask_area(p: dict) -> float:
    """Share of the photo that VisA marks as defective."""
    mask = MASKS / p["category"] / "Data" / "Masks" / "Anomaly" / f"{Path(p['key']).stem}.png"
    return float((np.asarray(Image.open(mask).convert("L")) > 0).mean())


def median(boards: list[dict], value: Callable[[dict], float]) -> dict:
    """The lower one of the two in the middle, so it is always a real board."""
    return sorted(boards, key=lambda p: (value(p), p["key"]))[(len(boards) - 1) // 2]


def choose(predictions: list[dict], area: Callable[[dict], float] = mask_area) -> list[dict]:
    """The boards in the order of the gallery. Which ones are in it does not depend on whether the
    system was right, apart from the places reserved for a pass, a false alarm and a miss. The order
    does: see `clear_hits`."""
    boards = [p for p in predictions if p["mode"] == "vlm_fewshot"]
    chosen = []
    for line, defect in DEFECTS:
        with_it = [p for p in boards if p["category"] == line and defect in p["true_types"]]
        fewest = min(len(p["true_types"]) for p in with_it)
        chosen.append(median([p for p in with_it if len(p["true_types"]) == fewest], area))

    def good(line: str, verdict: Verdict) -> dict:
        same = [p for p in boards if p["category"] == line and not p["is_defect"]]
        return median([p for p in same if p["verdict"] == verdict], lambda p: p["vlm_confidence"])

    chosen += [good(line, Verdict.OK) for line in GOOD_LINES]
    chosen.append(good(FALSE_ALARM_LINE, Verdict.DEFECT))
    chosen += [p for p in boards if p["is_defect"] and p["verdict"] == Verdict.OK]  # only one
    first = clear_hits(chosen)
    rest = [p for p in chosen if p not in first]
    random.Random(SEED).shuffle(rest)
    return [*first, *rest]


def clear_hits(chosen: list[dict]) -> list[dict]:
    """The first row: on each line, the defect reported right with the highest confidence, among the
    boards with a single label. Whoever looks at only one row sees how it usually goes."""
    hits = [p for p in chosen if [p["defect_type"]] == p["true_types"]]
    best = {p["category"]: p for p in sorted(hits, key=lambda p: (p["vlm_confidence"], p["key"]))}
    return [best[line] for line in sorted(best)]


def main() -> None:
    settings = get_settings().model_copy(update={"anomaly_backend": "patchcore"})
    pipeline = InspectionPipeline(build_detector(settings), None, settings)
    thresholds = {
        line["id"]: line["anomaly_threshold"]
        for line in json.loads((DATA_DIR / "product-lines.json").read_text("utf-8"))
    }
    run = ROOT / RUNS["main"]
    evaluated = datetime.strptime(run.name.removeprefix("evaluation-"), "%Y%m%d-%H%M%S")
    text = (run / "predictions.jsonl").read_text("utf-8")
    chosen = choose([json.loads(line) for line in text.splitlines() if line])

    FOLDER.mkdir(parents=True, exist_ok=True)
    for old in [*FOLDER.glob("board-*.jpg"), *FOLDER.glob("board-*.webp")]:
        old.unlink()
    samples = []
    for number, p in enumerate(chosen, 1):
        name = f"board-{number:02}-{p['category']}"  # says the line, not the answer
        photo = (ROOT / p["file"]).read_bytes()
        (FOLDER / f"{name}.jpg").write_bytes(photo)
        small, _ = to_webp(photo, quality=72)
        (FOLDER / f"{name}.webp").write_bytes(small)
        (FOLDER / f"{name}-thumb.webp").write_bytes(to_webp(photo, quality=70, side=THUMB)[0])

        inspection = to_inspection(p, evaluated.astimezone(UTC), thresholds[p["category"]])
        if inspection.needs_review:
            detection = pipeline.detect(Image.open(ROOT / p["file"]), p["category"], keep_map=True)
            heatmap, _ = to_webp(render_heatmap(detection.anomaly_map), quality=55)
            (FOLDER / f"{name}-heatmap.webp").write_bytes(heatmap)
            inspection.heatmap_key = name
            inspection.anomaly_score = detection.score
        out = InspectionOut.of(inspection).model_dump(mode="json")
        out |= {"image_url": f"/samples/{name}.webp"}
        if inspection.needs_review:
            out["heatmap_url"] = f"/samples/{name}-heatmap.webp"
        samples.append(
            {
                "name": name,
                "thumb_url": f"/samples/{name}-thumb.webp",
                "original": f"/samples/{name}.jpg",
                "product_line_id": p["category"],
                "true_types": p["true_types"],  # VisA's label; empty for a good board
                "inspection": out,
            }
        )
        print(name, p["key"], p["true_types"] or "good", "->", p["verdict"], p["defect_type"])
    write_json("samples.json", keep_translations("samples.json", samples))
    size = sum(f.stat().st_size for f in FOLDER.iterdir())
    print(f"{len(samples)} boards, {size / 1e6:.1f} MB in {FOLDER}")


if __name__ == "__main__":
    main()
