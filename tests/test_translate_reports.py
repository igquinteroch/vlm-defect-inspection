import json
import re
from types import SimpleNamespace

import pytest

from scripts import export_demo_snapshot as snapshot
from scripts import translate_reports


def published() -> list[dict]:
    files = [snapshot.DATA_DIR / name for name in translate_reports.FILES]
    return [snapshot.report_of(r) for f in files for r in json.loads(f.read_text("utf-8"))]


def test_every_published_report_has_spanish_next_to_the_original():
    for i in published():
        for field in ("description", "location"):
            assert bool(i[field]) == bool(i["report_es"][field])
            assert i[field] is None or i[field] != i["report_es"][field]


def test_instructions_do_not_address_the_reader_as_usted():
    """The interface says "tú", so the reports use the infinitive."""
    usted = re.compile(
        r"(?<!que se )\b(revise|rechace|retire|retrabaje|reemplace|limpie|enderece|coloque|envíe|"
        r"vuelva|verifique|\w*[áéíó]\w*el[oa]s?|usted)\b",
        re.IGNORECASE,
    )
    texts = [t for i in published() for t in i["report_es"].values() if t]
    assert [t for t in texts if usted.search(t)] == []


def test_only_missing_texts_are_translated_and_the_original_stays():
    old = {"description": "Bent pin", "location": "J1", "report_es": {"description": "Pin doblado"}}
    files = {"a": [old, {"description": "Fine", "location": None}], "b": []}
    assert translate_reports.missing_texts(files) == ["J1", "Fine"]
    translate_reports.add_translations(files, {"J1": "En J1", "Fine": "Bien"})
    assert old["description"] == "Bent pin"
    assert old["report_es"] == {"description": "Pin doblado", "location": "En J1"}
    assert files["a"][1]["report_es"] == {"description": "Bien", "location": None}
    assert translate_reports.missing_texts(files) == []


def test_a_reply_with_fewer_translations_is_refused():
    reply = SimpleNamespace(
        stop_reason="end_turn",
        usage=SimpleNamespace(input_tokens=1, output_tokens=1),
        content=[SimpleNamespace(type="text", text='{"translations": ["Uno"]}')],
    )
    client = SimpleNamespace(messages=SimpleNamespace(create=lambda **_: reply))
    with pytest.raises(SystemExit, match="1 translations for 2 texts"):
        translate_reports.translate(client, ["One", "Two"])
    assert translate_reports.translate(client, ["One"])[0] == ["Uno"]


def test_exporting_again_keeps_the_translations(tmp_path, monkeypatch):
    monkeypatch.setattr(snapshot, "DATA_DIR", tmp_path)
    spanish = {"description": "Bien", "location": None}
    report = {"description": "Fine", "location": None}
    snapshot.write_json("samples.json", [{"inspection": report | {"report_es": spanish}}])
    again = snapshot.keep_translations("samples.json", [{"inspection": dict(report)}])
    assert again[0]["inspection"]["report_es"] == spanish
    changed = {"inspection": {"description": "New", "location": None}}
    assert "report_es" not in snapshot.keep_translations("samples.json", [changed])[0]["inspection"]
