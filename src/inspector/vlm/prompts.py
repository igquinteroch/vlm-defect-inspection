"""Prompt templates. Kept in one place so prompt changes show up clearly in diffs and evals."""

JSON_CONTRACT = """
Respond with ONLY a JSON object, no prose, with exactly these keys:
{
  "verdict": "ok" | "defect" | "uncertain",
  "defect_type": string or null,       // e.g. "scratch", "crack", "contamination", "missing part"
  "location": string or null,          // plain language, e.g. "upper-left edge of the thread"
  "severity": "none" | "low" | "medium" | "high",
  "description": string,               // one or two sentences an operator can act on
  "confidence": number between 0 and 1
}
If you cannot tell, use "uncertain". Do not invent defects you cannot see.
""".strip()


def vlm_only_prompt(category: str) -> str:
    return (
        f"You are a quality inspector. The image shows a manufactured part of type '{category}'.\n"
        "Decide whether it has a visible defect.\n\n" + JSON_CONTRACT
    )


def fewshot_prompt(category: str, n_refs: int) -> str:
    return (
        f"You are a quality inspector for parts of type '{category}'.\n"
        f"The first {n_refs} image(s) are reference examples of GOOD parts. "
        "The LAST image is the part to inspect. Compare it against the references and decide "
        "whether it has a visible defect.\n\n" + JSON_CONTRACT
    )


def hybrid_prompt(category: str, anomaly_score: float) -> str:
    return (
        f"You are a quality inspector for parts of type '{category}'.\n"
        "An anomaly detection model flagged this part "
        f"(anomaly score {anomaly_score:.2f} on a 0-1 scale).\n"
        "Image 1: the full part, with the flagged region outlined in red.\n"
        "Image 2: a zoomed crop of the flagged region.\n"
        "Describe the defect in the flagged region. If the region looks normal, say so with "
        'verdict "ok"; the anomaly model can produce false alarms.\n\n' + JSON_CONTRACT
    )
