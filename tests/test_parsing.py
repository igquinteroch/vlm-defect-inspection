from inspector.schemas import Severity, Verdict
from inspector.vlm.parsing import parse_finding


def test_parses_json_wrapped_in_prose_and_fences():
    text = (
        'Here is my assessment:\n```json\n{"verdict": "defect", "defect_type": "scratch", '
        '"location": "top edge", "severity": "medium", "description": "Thin scratch.", '
        '"confidence": 0.8}\n```'
    )
    finding = parse_finding(text)
    assert finding.verdict == Verdict.DEFECT
    assert finding.severity == Severity.MEDIUM


def test_garbage_becomes_uncertain():
    finding = parse_finding("I think it looks fine?")
    assert finding.verdict == Verdict.UNCERTAIN
    assert finding.confidence == 0.0


def test_invalid_enum_becomes_uncertain():
    finding = parse_finding('{"verdict": "probably bad", "description": ""}')
    assert finding.verdict == Verdict.UNCERTAIN


def test_types_outside_the_catalog_become_other():
    def parsed(verdict, defect_type):
        text = f'{{"verdict": "{verdict}", "defect_type": {defect_type}}}'
        return parse_finding(text, ["melt", "other"]).defect_type

    assert parsed("defect", '"melt"') == "melt"
    assert parsed("defect", '"corrosion"') == "other"
    assert parsed("defect", "null") == "other"
    assert parsed("ok", '"melt"') is None
