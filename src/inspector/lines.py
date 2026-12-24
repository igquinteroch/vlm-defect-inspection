"""Everything the pipeline needs to know about one product line.

The app builds it from the database; the evals use the defaults evaluated in Phase 2.
"""

from collections.abc import Callable
from dataclasses import dataclass, field

from PIL import Image

from inspector.catalog import GOOD_BOARD, OTHER, OTHER_DESCRIPTION, catalog_for


@dataclass(frozen=True)
class LineConfig:
    id: str
    threshold: float
    defect_types: dict[str, str]  # id -> description, in prompt order, "other" last
    good_board: str | None = None
    load_references: Callable[[], list[Image.Image]] = field(default=list)  # only for few-shot


def with_other(defect_types: dict[str, str]) -> dict[str, str]:
    """ "other" is always available and always last."""
    named = {k: v for k, v in defect_types.items() if k != OTHER}
    return {**named, OTHER: OTHER_DESCRIPTION}


def default_line(
    category: str, threshold: float, load_references: Callable[[], list[Image.Image]] = list
) -> LineConfig:
    return LineConfig(
        id=category,
        threshold=threshold,
        defect_types=catalog_for(category),
        good_board=GOOD_BOARD.get(category),
        load_references=load_references,
    )
