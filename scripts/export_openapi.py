"""Write the API's OpenAPI document, from which web/ generates its typed client.

    python -m scripts.export_openapi           # update web/openapi.json
    python -m scripts.export_openapi --check   # fail if it is out of date (CI)

It needs no server and no database. Then run `npm run generate` in web/.
"""

import argparse
import json
from pathlib import Path

from inspector.api.main import app

OUTPUT = Path(__file__).resolve().parents[1] / "web" / "openapi.json"


def render() -> str:
    return json.dumps(app.openapi(), indent=2, ensure_ascii=False) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="only compare, do not write")
    if parser.parse_args().check:
        if not OUTPUT.exists() or json.loads(OUTPUT.read_text("utf-8")) != app.openapi():
            raise SystemExit(
                f"{OUTPUT.name} is out of date. Run `python -m scripts.export_openapi` and then "
                "`npm run generate` in web/."
            )
        return
    OUTPUT.parent.mkdir(exist_ok=True)
    OUTPUT.write_text(render(), "utf-8")
    print(f"Wrote {OUTPUT}")


if __name__ == "__main__":
    main()
