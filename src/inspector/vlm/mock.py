from PIL import Image

from inspector.schemas import Severity, Verdict, VLMFinding


class MockVLM:
    """Offline stand-in. Lets the API, tests and CI run without an API key."""

    def inspect(self, images: list[Image.Image], prompt: str) -> VLMFinding:
        flagged = "flagged" in prompt
        return VLMFinding(
            verdict=Verdict.DEFECT if flagged else Verdict.UNCERTAIN,
            defect_type="mock_defect" if flagged else None,
            location="flagged region" if flagged else None,
            severity=Severity.MEDIUM if flagged else Severity.NONE,
            description="Mock VLM response (set INSPECTOR_VLM_BACKEND=anthropic for real output).",
            confidence=0.5,
        )
