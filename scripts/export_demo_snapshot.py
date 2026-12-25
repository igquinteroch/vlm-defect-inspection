"""Freeze the demo data into web/, so the web app works without a backend.

    python -m scripts.export_demo_snapshot --api http://localhost:8000
    python -m scripts.export_demo_snapshot --results-only     # no API needed

Run `python -m scripts.import_demo` first. Everything about boards comes from the running API and
only with source=demo; the metrics are the backend's own numbers, never recomputed here. The
evaluation's numbers come from results/.

Written to web/src/demo/ (JSON) and web/public/demo/ (photos, heatmaps and CSV). Photos are reduced
to 960 px and converted to WebP. See web/public/demo/ATTRIBUTION.md before changing that.
"""

import argparse
import io
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "web" / "src" / "demo"
PUBLIC_DIR = ROOT / "web" / "public" / "demo"
RUNS = {
    "main": "results/eval-main/evaluation-20261224-093653",
    "opus": "results/eval-opus/evaluation-20261224-095319",
}

MAX_SIDE = 960
PASSED_PER_LINE = 3  # boards the system passed, as samples for the Inspect screen
API = "/api/v1"

RESULT_FIELDS = (
    "category mode n precision recall recall_low recall_high recall_with_review false_alarm_rate "
    "type_match_rate review_rate_good vlm_call_rate cost_per_board_usd p50_latency_ms"
).split()


def to_webp(data: bytes, quality: int, side: int = MAX_SIDE) -> tuple[bytes, float]:
    """The reduced image and its scale against the original."""
    image = ImageOps.exif_transpose(Image.open(io.BytesIO(data)))
    width = image.width
    image.thumbnail((side, side), Image.Resampling.LANCZOS)
    output = io.BytesIO()
    image.save(output, "WEBP", quality=quality, method=4)
    return output.getvalue(), image.width / width


def spread(items: list, n: int) -> list:
    """n items at even distances, chosen by position and never by content."""
    if len(items) <= n:
        return items
    return [items[round(i * (len(items) - 1) / (n - 1))] for i in range(n)]


def fetch_inspections(client: httpx.Client, **filters) -> list[dict]:
    items = []
    while True:
        page = client.get(
            f"{API}/inspections",
            params={"source": "demo", "limit": 200, "offset": len(items), **filters},
        )
        body = page.raise_for_status().json()
        items += body["items"]
        if len(items) >= body["total"] or not body["items"]:
            return items


def freeze_board(client: httpx.Client, board: dict, folder: Path) -> dict:
    """Save the board's images and point the record at them."""
    photo = client.get(board["image_url"]).raise_for_status().content
    data, scale = to_webp(photo, quality=72)
    (folder / f"{board['id']}.webp").write_bytes(data)
    frozen = board | {"image_url": f"/demo/boards/{board['id']}.webp"}
    if board["heatmap_url"]:
        heatmap = client.get(board["heatmap_url"]).raise_for_status().content
        (folder / f"{board['id']}-heatmap.webp").write_bytes(to_webp(heatmap, quality=55)[0])
        frozen["heatmap_url"] = f"/demo/boards/{board['id']}-heatmap.webp"
    if board["bbox"]:  # in pixels of the photo, which is now smaller
        frozen["bbox"] = {side: round(value * scale) for side, value in board["bbox"].items()}
    return frozen


def freeze_line(client: httpx.Client, line: dict, folder: Path) -> dict:
    references = []
    for number, reference in enumerate(line["references"], 1):
        photo = client.get(reference["url"]).raise_for_status().content
        name = f"{line['id']}-{number}.webp"
        (folder / name).write_bytes(to_webp(photo, quality=72)[0])
        references.append(reference | {"url": f"/demo/references/{name}"})
    return line | {"references": references}


def clean_folder(name: str, pattern: str) -> Path:
    """Only removes files this script writes, never ATTRIBUTION.md."""
    folder = PUBLIC_DIR / name
    folder.mkdir(parents=True, exist_ok=True)
    for old in folder.glob(pattern):
        old.unlink()
    return folder


def write_json(name: str, value) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    text = json.dumps(value, indent=1, ensure_ascii=False)
    (DATA_DIR / name).write_text(text + "\n", "utf-8")


def report_of(record: dict) -> dict:
    """The inspection inside a record: samples.json wraps it, inspections.json does not."""
    return record.get("inspection", record)


def keep_translations(name: str, records: list[dict]) -> list[dict]:
    """Carry over the Spanish of the reports that did not change (scripts/translate_reports.py)."""

    def key(i: dict) -> tuple:
        return i["description"], i["location"]

    path = DATA_DIR / name
    old = map(report_of, json.loads(path.read_text("utf-8"))) if path.exists() else []
    known = {key(i): i["report_es"] for i in old if "report_es" in i}
    missing = 0
    for i in map(report_of, records):
        if key(i) in known:
            i["report_es"] = known[key(i)]
        else:
            missing += 1
    if missing:
        print(f"{name}: {missing} reports have no Spanish. Run python -m scripts.translate_reports")
    return records


def export_boards(client: httpx.Client, workers: int = 4) -> None:
    boards = fetch_inspections(client)
    if not boards:
        raise SystemExit("The API has no demo data. Run `python -m scripts.import_demo` first.")
    lines = client.get(f"{API}/product-lines").raise_for_status().json()

    chosen = [b for b in boards if b["review_status"] != "not_required"]
    for line in lines:
        passed = [
            b
            for b in boards
            if b["product_line_id"] == line["id"] and b["review_status"] == "not_required"
        ]
        chosen += spread(passed, PASSED_PER_LINE)
    chosen.sort(key=lambda b: (b["created_at"], b["id"]), reverse=True)

    folder = clean_folder("boards", "*.webp")
    with ThreadPoolExecutor(workers) as pool:
        frozen = list(pool.map(lambda b: freeze_board(client, b, folder), chosen))
    folder = clean_folder("references", "*.webp")
    lines = [freeze_line(client, line, folder) for line in lines]

    plant = client.get(f"{API}/metrics/trend").raise_for_status().json()["timezone"]
    days = [
        datetime.fromisoformat(b["created_at"]).astimezone(ZoneInfo(plant)).date() for b in boards
    ]
    exports = clean_folder("exports", "*.csv")
    metrics = {}
    for line_id in [None, *(line["id"] for line in lines)]:
        params = {"source": "demo"} | ({"product_line_id": line_id} if line_id else {})

        def get(path: str, params=params, **extra) -> httpx.Response:
            return client.get(f"{API}{path}", params=params | extra).raise_for_status()

        key = line_id or "all"
        metrics[key] = {
            "summary": get("/metrics/summary").json(),
            "defect_types": get("/metrics/defect-types").json(),
            "trend": get("/metrics/trend", date_from=min(days), date_to=max(days)).json(),
        }
        (exports / f"{key}.csv").write_bytes(get("/inspections/export.csv").content)

    write_json("inspections.json", keep_translations("inspections.json", frozen))
    write_json("product-lines.json", lines)
    write_json("metrics.json", metrics)
    size = sum(f.stat().st_size for f in PUBLIC_DIR.rglob("*") if f.is_file())
    print(f"{len(frozen)} boards of {len(boards)}, {size / 1e6:.1f} MB in {PUBLIC_DIR}")


def hybrid_breakdown(predictions: list[dict]) -> dict:
    """Where the hybrid lost defects, and what its VLM step filtered."""
    boards = [p for p in predictions if p["mode"] == "hybrid"]
    missed = [p for p in boards if p["is_defect"] and p["verdict"] != "defect"]
    flagged_good = [p for p in boards if not p["is_defect"] and p["vlm_called"]]
    return {
        "defects": sum(p["is_defect"] for p in boards),
        "missed": len(missed),
        "missed_by_patchcore": sum(not p["vlm_called"] for p in missed),
        "missed_by_vlm": sum(p["vlm_called"] for p in missed),
        "patchcore_false_alarms": len(flagged_good),
        "false_alarms_removed_by_vlm": sum(p["verdict"] != "defect" for p in flagged_good),
    }


def export_results() -> None:
    def rows(entries: list[dict], *extra: str) -> list[dict]:
        return [{field: e[field] for field in (*extra, *RESULT_FIELDS)} for e in entries]

    run = {name: json.loads((ROOT / path / "run.json").read_text()) for name, path in RUNS.items()}
    summary = {
        name: json.loads((ROOT / path / "summary.json").read_text()) for name, path in RUNS.items()
    }
    lines = (ROOT / RUNS["main"] / "predictions.jsonl").read_text("utf-8").splitlines()
    predictions = [json.loads(line) for line in lines if line]
    baseline = [p for p in predictions if p["mode"] == "vlm_fewshot"]
    opus = [m for m in summary["opus"]["modes"] if m["mode"] == "hybrid"]
    write_json(
        "results.json",
        {
            "boards": len(baseline),
            "defective": sum(p["is_defect"] for p in baseline),
            "good": sum(not p["is_defect"] for p in baseline),
            "targets": {"recall": 0.98, "false_alarm_rate": 0.05},  # docs/client-brief.md
            "models": {name: r["vlm_model"] for name, r in run.items()},
            "modes": rows(summary["main"]["modes"]),
            "hybrid_opus": rows(opus),
            "sensitivity": rows(
                [s for s in summary["main"]["sensitivity"] if s["category"] == "all"], "setting"
            ),
            "hybrid": hybrid_breakdown(predictions),
        },
    )
    print(f"Wrote {DATA_DIR / 'results.json'}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--api", default="http://localhost:8000", help="address of the running API")
    parser.add_argument("--results-only", action="store_true", help="only the evaluation's numbers")
    args = parser.parse_args()
    export_results()
    if not args.results_only:
        with httpx.Client(base_url=args.api, timeout=60) as client:
            export_boards(client)


if __name__ == "__main__":
    main()
