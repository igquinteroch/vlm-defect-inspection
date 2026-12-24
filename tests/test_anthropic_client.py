"""AnthropicVLM against a fake SDK: request shape, usage and cost. No network."""

import json
import sys
from types import SimpleNamespace

import pytest
from PIL import Image

from inspector.vlm.anthropic_client import AnthropicVLM

REPLY = {
    "description": "Solder bridge.",
    "verdict": "defect",
    "defect_type": "melt",
    "location": "header",
    "severity": "high",
    "confidence": 0.9,
}


@pytest.fixture
def api(monkeypatch):
    state = SimpleNamespace(requests=[], stop_reason="end_turn", text=json.dumps(REPLY))

    def create(**kwargs):
        state.requests.append(kwargs)
        usage = SimpleNamespace(
            input_tokens=1000,
            output_tokens=200,
            cache_read_input_tokens=4000,
            cache_creation_input_tokens=None,
        )
        content = [SimpleNamespace(type="thinking"), SimpleNamespace(type="text", text=state.text)]
        return SimpleNamespace(content=content, usage=usage, stop_reason=state.stop_reason)

    client = SimpleNamespace(messages=SimpleNamespace(create=create))
    fake = SimpleNamespace(Anthropic=lambda **kwargs: client)
    monkeypatch.setitem(sys.modules, "anthropic", fake)
    return state


def inspect(shared_images=0):
    images = [(f"Image {i}", Image.new("RGB", (8, 8))) for i in range(3)]
    vlm = AnthropicVLM("claude-sonnet-5-6")
    return vlm.inspect(images, "Inspect.", ["melt", "other"], shared_images)


def test_request_and_cost(api):
    result = inspect(shared_images=2)
    (request,) = api.requests
    assert "temperature" not in request  # rejected by current models
    assert request["output_config"]["effort"] == "low"
    schema = request["output_config"]["format"]["schema"]
    assert schema["properties"]["defect_type"]["anyOf"][0]["enum"] == ["melt", "other"]
    images = [b for b in request["messages"][0]["content"] if b["type"] == "image"]
    assert ["cache_control" in b for b in images] == [False, True, False]
    assert result.finding.defect_type == "melt"
    # $2 / $10 per million, cache reads at $0.10
    assert result.usage.cost_usd == pytest.approx((1000 * 2 + 200 * 10 + 4000 * 0.1) / 1e6)


@pytest.mark.parametrize("stop_reason", ["max_tokens", "refusal", "schema_enforcement_failed"])
def test_incomplete_replies_are_uncertain_but_still_cost(api, stop_reason):
    api.stop_reason = stop_reason
    result = inspect()
    assert result.finding.verdict == "uncertain"
    assert stop_reason in result.finding.description
    assert result.usage.cost_usd > 0


def test_unknown_price_fails_before_any_call(api):
    with pytest.raises(ValueError, match="No price"):
        AnthropicVLM("claude-unknown")
    assert not api.requests
