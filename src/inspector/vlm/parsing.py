import json
import re

from pydantic import ValidationError

from inspector.catalog import OTHER
from inspector.schemas import Verdict, VLMFinding

_JSON_BLOCK = re.compile(r"\{.*\}", re.DOTALL)


def parse_finding(text: str, defect_types: list[str] | None = None) -> VLMFinding:
    """Parse the VLM's reply into a validated finding.

    VLMs sometimes wrap JSON in prose or code fences, so we extract the outermost object.
    Anything unparseable becomes an explicit "uncertain" result instead of crashing the request.
    With `defect_types`, a defect outside that list (or without a type) becomes "other".
    """
    match = _JSON_BLOCK.search(text)
    if not match:
        return unusable(f"could not be parsed: {text[:200]}")
    try:
        finding = VLMFinding.model_validate(json.loads(match.group(0)))
    except (json.JSONDecodeError, ValidationError):
        return unusable(f"could not be parsed: {text[:200]}")
    if defect_types is not None:
        if finding.verdict != Verdict.DEFECT:
            finding.defect_type = None
        elif finding.defect_type not in defect_types:
            finding.defect_type = OTHER
    return finding


def unusable(reason: str) -> VLMFinding:
    return VLMFinding(
        verdict=Verdict.UNCERTAIN,
        description=f"VLM response {reason}",
        confidence=0.0,
    )
