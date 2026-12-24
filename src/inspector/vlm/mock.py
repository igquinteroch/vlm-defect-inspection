from PIL import Image

from inspector.schemas import Severity, Verdict, VLMFinding, VLMResult, VLMUsage


class MockVLM:
    """Offline stand-in. Lets the API, tests and CI run without an API key. Costs nothing."""

    def inspect(
        self,
        images: list[tuple[str, Image.Image]],
        prompt: str,
        defect_types: list[str],
        shared_images: int = 0,
    ) -> VLMResult:
        flagged = "flagged" in prompt
        finding = VLMFinding(
            verdict=Verdict.DEFECT if flagged else Verdict.UNCERTAIN,
            defect_type=defect_types[0] if flagged else None,
            location="flagged region" if flagged else None,
            severity=Severity.MEDIUM if flagged else Severity.NONE,
            description="Mock VLM response (set INSPECTOR_VLM_BACKEND=anthropic for real output).",
            confidence=0.5,
        )
        return VLMResult(finding=finding, usage=VLMUsage(model="mock"))
