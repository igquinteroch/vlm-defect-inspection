"""Anthropic list prices in USD per million tokens (checked 2026-12-24)."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Price:
    input: float
    output: float
    cache_read: float
    cache_write: float  # 5-minute cache


PRICES = {
    "claude-opus-5-6": Price(input=4.0, output=20.0, cache_read=0.20, cache_write=5.00),
    "claude-sonnet-5-6": Price(input=2.0, output=10.0, cache_read=0.10, cache_write=2.50),
}


def cost_usd(
    model: str, input_tokens: int, output_tokens: int, cache_read: int = 0, cache_write: int = 0
) -> float:
    if model not in PRICES:
        raise ValueError(f"No price for '{model}'. Add it to inspector/vlm/pricing.py.")
    p = PRICES[model]
    total = (
        input_tokens * p.input
        + output_tokens * p.output
        + cache_read * p.cache_read
        + cache_write * p.cache_write
    )
    return total / 1_000_000
