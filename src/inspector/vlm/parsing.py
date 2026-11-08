import json
import re

from pydantic import ValidationError

from inspector.schemas import Verdict, VLMFinding

_JSON_BLOCK = re.compile(r"\{.*\}", re.DOTALL)


def parse_finding(text: str) -> VLMFinding:
    """Parse the VLM's reply into a validated finding.

    VLMs sometimes wrap JSON in prose or code fences, so we extract the outermost object.
    Anything unparseable becomes an explicit "uncertain" result instead of crashing the request.
    """
    match = _JSON_BLOCK.search(text)
    if not match:
        return _unparseable(text)
    try:
        return VLMFinding.model_validate(json.loads(match.group(0)))
    except (json.JSONDecodeError, ValidationError):
        return _unparseable(text)


def _unparseable(text: str) -> VLMFinding:
    return VLMFinding(
        verdict=Verdict.UNCERTAIN,
        description=f"VLM response could not be parsed: {text[:200]}",
        confidence=0.0,
    )
