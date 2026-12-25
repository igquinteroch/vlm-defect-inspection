"""Translate the model's stored reports to Spanish, once, for the web app.

    set -a; source .env; set +a
    python -m scripts.translate_reports [--max-cost-usd 1] [--dry-run]

Paid. Reads the texts of web/src/demo/inspections.json and samples.json and writes `report_es` in
the same record, next to the English original, which never changes. The evaluated prompts are not
involved: this is another request, with only the text. Texts that already have a translation are not
sent again.
"""

import argparse
import json
import re

from inspector.vlm.pricing import cost_usd
from scripts.export_demo_snapshot import DATA_DIR, report_of, write_json

FILES = ("samples.json", "inspections.json")
MODEL = "claude-opus-5-6"
MAX_TOKENS = 8000
BATCH = 25

PROMPT = """Translate these quality inspection notes about printed circuit boards from English to \
Mexican Spanish. A plant operator will read them next to the photo of the board.

- Say exactly what the original says. Keep its doubts and its instructions; add and remove \
nothing, and do not correct it even if it looks wrong.
- Plain, natural Spanish. Put instructions in the infinitive (revisar, reemplazar), not as "usted".
- Leave reference designators and text printed on the board as they are: U2, C6/C3, VCC, HC-SR04.
- Use these terms: board = placa; pin = pin; header = conector de pines; pad = pad; \
solder = soldadura; solder joint = punto de soldadura; solder bridge = puente de soldadura; \
silkscreen = serigrafía; trace = pista; scratch = rayón; chip = chip; \
clear LED = LED transparente; black LED = LED negro; \
transducer = transductor; mesh = malla; crystal = cristal; potentiometer = potenciómetro; \
reference boards / good boards = placas de referencia / placas buenas; flux = flux; lint = pelusa.
- Return one translation per note, in the same order.

"""

SCHEMA = {
    "type": "object",
    "properties": {"translations": {"type": "array", "items": {"type": "string"}}},
    "required": ["translations"],
    "additionalProperties": False,
}


# "Los pines del conector de pines" says the same word twice.
REPEATED = re.compile(r"(\bpin(?:es)?\b(?: [\w(),/]+){0,5}?) del conector de pines", re.IGNORECASE)


def tidy(text: str) -> str:
    return REPEATED.sub(r"\1 del conector", text.strip())


def missing_texts(files: dict[str, list[dict]]) -> list[str]:
    """Every different text without a translation, in a stable order."""
    texts = {}
    for i in (report_of(r) for records in files.values() for r in records):
        done = i.get("report_es", {})
        for field in ("description", "location"):
            if i[field] and not done.get(field):
                texts[i[field]] = None
    return list(texts)


def add_translations(files: dict[str, list[dict]], spanish: dict[str, str]) -> None:
    for i in (report_of(r) for records in files.values() for r in records):
        done = i.get("report_es", {})
        i["report_es"] = {
            field: (done.get(field) or spanish[i[field]]) if i[field] else None
            for field in ("description", "location")
        }


def translate(client, texts: list[str]) -> tuple[list[str], float]:
    response = client.messages.create(
        model=MODEL,
        max_tokens=MAX_TOKENS,
        output_config={"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}},
        messages=[{"role": "user", "content": PROMPT + json.dumps(texts, ensure_ascii=False)}],
    )
    cost = cost_usd(MODEL, response.usage.input_tokens, response.usage.output_tokens)
    if response.stop_reason != "end_turn":
        raise SystemExit(f"Stopped with {response.stop_reason} after ${cost:.4f}. Nothing written.")
    text = next(b.text for b in reversed(response.content) if b.type == "text")
    result = json.loads(text)["translations"]
    if len(result) != len(texts) or not all(t.strip() for t in result):
        raise SystemExit(f"{len(result)} translations for {len(texts)} texts. Nothing written.")
    return [tidy(t) for t in result], cost


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--max-cost-usd", type=float, default=1.0)
    parser.add_argument("--dry-run", action="store_true", help="count the texts, call nothing")
    args = parser.parse_args()

    files = {name: json.loads((DATA_DIR / name).read_text("utf-8")) for name in FILES}
    texts = missing_texts(files)
    print(f"{len(texts)} texts, {sum(map(len, texts))} characters")
    if args.dry_run or not texts:
        return

    import anthropic  # lazy: optional dependency

    client = anthropic.Anthropic(max_retries=3, timeout=180)
    worst = cost_usd(MODEL, 6000, MAX_TOKENS)  # the most that one request can cost
    spanish, spent = {}, 0.0
    for start in range(0, len(texts), BATCH):
        if spent + worst > args.max_cost_usd:
            raise SystemExit(f"Stopped at ${spent:.4f}, before the limit. Nothing written.")
        batch = texts[start : start + BATCH]
        result, cost = translate(client, batch)
        spanish |= dict(zip(batch, result, strict=True))
        spent += cost
        print(f"{len(spanish)}/{len(texts)}  ${spent:.4f}")
    add_translations(files, spanish)
    for name, records in files.items():
        write_json(name, records)


if __name__ == "__main__":
    main()
