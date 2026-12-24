# Production image for Cloud Run: API, PatchCore on CPU and the four models.
#   docker build -f deploy/Dockerfile .        (from the repository root)
# The Dockerfile in the root builds the light image for local development, without torch.
FROM python:3.12-slim-bookworm

WORKDIR /app

# Layers go from the ones that change least to the ones that change most: a deploy that only
# changes the code uploads a few hundred KB.
COPY deploy/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# The models travel in the image: Cloud Run streams it, so a larger image does not slow the start,
# while a download would, and would also need memory for the files (docs/decisions.md #32).
# They are pickles, which run code when they load. The commit fixes the exact files.
ARG MODELS_REPO=igquinteroch/patchcore-visa-pcb
ARG MODELS_REVISION=256bd1d2f44cfc3f57c0d867e436c30034d3369d
RUN hf download "$MODELS_REPO" --revision "$MODELS_REVISION" --include "*/model.pt" \
        --local-dir models \
    && rm -rf models/.cache /root/.cache \
    && test "$(ls models/*/model.pt | wc -l)" -eq 4

COPY pyproject.toml README.md ./
COPY src ./src
RUN pip install --no-cache-dir --no-deps . && useradd --create-home appuser

USER appuser
ENV PYTHONUNBUFFERED=1 TRUST_REMOTE_CODE=1

# Fails the build, not the first visitor, if torch, anomalib or a model cannot load.
RUN python -c "from pathlib import Path; from PIL import Image; \
from inspector.anomaly.patchcore import PatchCoreDetector; \
d = PatchCoreDetector(Path('models')); \
[d.predict(Image.new('RGB', (640, 480)), c) for c in ('pcb1', 'pcb2', 'pcb3', 'pcb4')]"

CMD ["sh", "-c", "exec uvicorn inspector.api.main:app --host 0.0.0.0 --port ${PORT:-8080}"]
