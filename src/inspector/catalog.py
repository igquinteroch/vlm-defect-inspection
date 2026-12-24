"""What a VLM needs to know about each product line: how a good board looks and its defect types.

The catalog holds the only defect types a report may name.

Ids are VisA's own labels, so reports and ground truth use the same vocabulary. Type
descriptions were written from calibration images, and good boards from train/good, never from
evaluation images (docs/decisions.md #10, #13).
"""

OTHER = "other"
OTHER_DESCRIPTION = "a visible defect that fits no other type"

_MODULE = {
    "melt": "excess or spilled solder: blobs, splashes or bridges between pins or components",
    "scratch": "scratch marks on the board surface, usually light blue or white lines",
}
_SENSOR_BOARD = {
    "bent": "a header pin still in place but bent, crossed or out of line",
    **_MODULE,
    "missing": "a component absent, leaving bare pads, or header pins cut or broken off",
}

DEFECT_CATALOG: dict[str, dict[str, str]] = {
    "pcb1": {
        **_SENSOR_BOARD,
        "missing": (
            "a part absent from its place: a transducer, its mesh cover, the crystal or a pin"
        ),
    },
    "pcb2": _SENSOR_BOARD,
    "pcb3": {
        **_SENSOR_BOARD,
        "bent": "an LED or header pin bent away from its normal position",
        "missing": "an LED, header pin or small component absent, leaving bare pads",
    },
    "pcb4": {
        "burnt": "a charred or blackened component or board area",
        "scratch": "scratch marks on the board surface, usually light blue or white lines",
        "missing": "a component absent from its place, leaving bare pads",
        "damage": "a deformed, dented, torn or broken part, often the metal USB connector",
        "extra": "a foreign object, or a part or material that does not belong on the board",
        "wrong place": "a component mounted in the wrong position or shifted off its pads",
        "dirt": "stains, rust-like spots or residue, often on the metal USB connector",
    },
}


def catalog_for(category: str) -> dict[str, str]:
    """Allowed defect types for a product line. Lines without a catalog only have "other"."""
    return {**DEFECT_CATALOG.get(category, {}), OTHER: OTHER_DESCRIPTION}


GOOD_BOARD: dict[str, str] = {
    "pcb1": (
        "two round ultrasonic transducers with mesh covers, a silver crystal between them and four "
        "straight, parallel header pins with separate solder joints"
    ),
    "pcb2": (
        "three black chips (U1, U2, U3), two columns of six small components each, every outline "
        "filled, and a black header with four straight, parallel pins of equal length"
    ),
    "pcb3": (
        "a clear LED and a black LED side by side, both pointing straight out over the board edge, "
        "three straight header pins on the opposite edge, one 8-pin chip, a blue potentiometer and "
        "a small component soldered in every outline"
    ),
    "pcb4": (
        "a clean, undeformed metal USB connector on the left edge, one 8-pin chip and a component "
        "soldered in every white outline. The square corner pads (IN+, IN-, BAT+, BAT-) and the "
        "loose pads around the USB connector are bare by design"
    ),
}
