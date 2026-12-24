"""Prompt templates. Kept in one place so prompt changes show up clearly in diffs and evals.

The reply format is enforced by the API (see anthropic_client.finding_schema), so prompts only
explain what the fields mean.
"""

from inspector.catalog import GOOD_BOARD, catalog_for


def _reply_rules(category: str) -> str:
    types = "\n".join(f"- {name}: {text}" for name, text in catalog_for(category).items())
    good = GOOD_BOARD.get(category)
    looks = (
        f"A good board of this line has {good}. Good boards are always fully assembled: a part "
        "from this description that is not there is a defect, not a design variant.\n\n"
        if good
        else ""
    )
    return (
        f"{looks}Defect types for this product line:\n"
        f"{types}\n\n"
        "How to fill in the report:\n"
        "- description: one or two sentences an operator can act on, based on what you see.\n"
        '- verdict: "defect" if you can see a defect, "ok" if the board looks normal, "uncertain" '
        "if the image does not let you tell. Do not report defects you cannot see. "
        "Loose lint or fibres, dust and faint handling marks are normal, not defects.\n"
        "- defect_type: the type above that fits best, or null if the verdict is not "
        '"defect". With several defects, name the most evident one.\n'
        "- location: where it is, in plain language, or null.\n"
        '- severity: "none" when there is no defect.\n'
        "- confidence: how sure you are of the verdict, from 0 to 1."
    )


def vlm_only_prompt(category: str) -> str:
    return (
        "You are a quality inspector for printed circuit boards. The image shows one board of "
        f"product line '{category}'. Decide whether it has a visible defect.\n\n"
        + _reply_rules(category)
    )


def fewshot_prompt(category: str) -> str:
    return (
        "You are a quality inspector for printed circuit boards of product line "
        f"'{category}'. The reference images show GOOD boards. Compare the board to inspect with "
        "them and decide whether it has a visible defect. Boards may be rotated or lit "
        "differently; that is not a defect.\n\n" + _reply_rules(category)
    )


def hybrid_prompt(category: str, anomaly_score: float) -> str:
    return (
        "You are a quality inspector for printed circuit boards of product line "
        f"'{category}'. An anomaly detection model flagged this board (anomaly score "
        f"{anomaly_score:.2f} on a 0-1 scale). The first image is the full board with the most "
        "anomalous region outlined in red; the second is a zoomed crop of that region. The model "
        "is set to be very sensitive, so many flagged boards are normal: decide whether there is "
        "a real defect, in the region or elsewhere on the board.\n\n" + _reply_rules(category)
    )
