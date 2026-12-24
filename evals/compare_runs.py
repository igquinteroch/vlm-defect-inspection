"""Compare two runs on the boards both sent to the VLM. Makes no calls.

Usage:
    python -m evals.compare_runs results/<run A> results/<run B>

With the same settings twice it measures how much the VLM varies; with two models or prompts, which
one is better. Good boards the VLM did not call defective count as filtered false alarms.
"""

import argparse
from pathlib import Path

from evals.metrics import summarize
from evals.records import load_records, record_id, to_sample


def compare(a: list[dict], b: list[dict]) -> dict[str, dict]:
    calls_a = {record_id(r): r for r in a if r["vlm_called"]}
    calls_b = {record_id(r): r for r in b if r["vlm_called"]}
    result = {}
    for mode in dict.fromkeys(m for _, _, m in calls_a):
        ids = [i for i in calls_a if i in calls_b and i[2] == mode]
        pairs = [(calls_a[i], calls_b[i]) for i in ids]
        result[mode] = {
            "boards": len(pairs),
            "verdict_changed": sum(x["verdict"] != y["verdict"] for x, y in pairs),
            "type_changed": sum(
                x["verdict"] == y["verdict"] and x["defect_type"] != y["defect_type"]
                for x, y in pairs
            ),
            "a": _totals([x for x, _ in pairs]),
            "b": _totals([y for _, y in pairs]),
        }
    return result


def _totals(records: list[dict]) -> dict:
    good = [r for r in records if not r["is_defect"]]
    bad = [r for r in records if r["is_defect"]]
    caught = [r for r in bad if r["verdict"] == "defect"]
    summary = summarize([to_sample(r) for r in records])
    return {
        "defects_kept": f"{len(caught)}/{len(bad)}",
        "type_match": f"{sum(r['defect_type'] in r['true_types'] for r in caught)}/{len(caught)}",
        "false_alarms_filtered": f"{sum(r['verdict'] != 'defect' for r in good)}/{len(good)}",
        "uncertain": sum(r["verdict"] == "uncertain" for r in records),
        "cost_per_call": round(summary.cost_per_board_usd, 5),
        "p50_latency_s": round(summary.p50_latency_ms / 1000, 2),
    }


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("run_a", type=Path)
    parser.add_argument("run_b", type=Path)
    args = parser.parse_args(argv)
    for mode, r in compare(load_records(args.run_a), load_records(args.run_b)).items():
        print(f"{mode}: {r['boards']} boards, verdict changed in {r['verdict_changed']}, ", end="")
        print(f"only the type in {r['type_changed']}")
        print(f"  A {r['a']}\n  B {r['b']}")


if __name__ == "__main__":
    main()
