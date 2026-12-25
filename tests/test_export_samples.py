import json
from collections import Counter

from inspector.api.schemas import InspectionOut
from scripts import export_samples
from scripts.export_demo_snapshot import DATA_DIR


def prediction(line, key, types, verdict="defect", confidence=0.9, reported=None) -> dict:
    return {
        "mode": "vlm_fewshot",
        "category": line,
        "key": key,
        "is_defect": bool(types),
        "true_types": types,
        "verdict": verdict,
        "defect_type": reported or (types[0] if types and verdict == "defect" else None),
        "vlm_confidence": confidence,
    }


def test_samples_follow_the_rules():
    boards = []
    for line, defect in export_samples.DEFECTS:
        sure = 0.95 if defect in ("missing", "dirt") else 0.9
        wrong = "extra" if defect == "burnt" else None
        boards += [
            prediction(line, f"{defect}-{n}", [defect], "defect", sure, wrong) for n in range(1, 4)
        ]
        boards.append(prediction(line, f"{defect}-0", [defect, "another"]))
    for line in ("pcb1", "pcb2", "pcb3"):
        for n in range(3):
            boards.append(prediction(line, f"good-{n}", [], "ok", n / 10))
            boards.append(prediction(line, f"alarm-{n}", [], "defect", n / 10))
    boards.append(prediction("pcb1", "missed", ["melt"], "ok"))
    other_mode = [p | {"mode": "hybrid", "key": "never"} for p in boards]

    chosen = export_samples.choose(boards + other_mode, area=lambda p: int(p["key"][-1]))
    # The first row: the surest hit of each line. "-2" is the median area with fewest labels.
    assert [p["key"] for p in chosen[:4]] == ["bent-2", "missing-2", "scratch-2", "dirt-2"]
    assert {p["key"] for p in chosen} == {f"{t}-2" for _, t in export_samples.DEFECTS} | {
        "good-1",
        "alarm-1",
        "missed",
    }
    assert len(chosen) == 12
    assert chosen == export_samples.choose(boards, area=lambda p: int(p["key"][-1]))


def test_the_published_samples_have_each_kind_of_result():
    samples = json.loads((DATA_DIR / "samples.json").read_text("utf-8"))
    boards = [(s["true_types"], InspectionOut.model_validate(s["inspection"])) for s in samples]
    first_row = boards[:4]
    assert [i.product_line_id for _, i in first_row] == ["pcb1", "pcb2", "pcb3", "pcb4"]
    assert all(types == [i.defect_type] for types, i in first_row)
    kinds = Counter(
        "good" if i.verdict == "ok" and not types
        else "false alarm" if not types
        else "missed" if i.verdict == "ok"
        else "right" if i.defect_type in types
        else "wrong type"
        for types, i in boards
    )  # fmt: skip
    assert kinds == {"right": 7, "good": 2, "wrong type": 1, "false alarm": 1, "missed": 1}
    assert {s["product_line_id"] for s in samples} == {"pcb1", "pcb2", "pcb3", "pcb4"}
    for sample in samples:
        for url in (sample["original"], sample["inspection"]["image_url"]):
            assert (export_samples.FOLDER.parent / url.removeprefix("/")).exists()
