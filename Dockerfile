# Lightweight image: API + VLM client. Anomaly models are trained elsewhere (Colab/Kaggle)
# and mounted into /app/models. Build with --build-arg EXTRAS=vlm,anomaly to include torch.
FROM python:3.12-slim

ARG EXTRAS=vlm
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY pyproject.toml README.md ./
COPY src ./src
RUN pip install ".[${EXTRAS}]"

RUN useradd --create-home appuser && mkdir storage && chown appuser storage
USER appuser

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/health')"

CMD ["uvicorn", "inspector.api.main:app", "--host", "0.0.0.0", "--port", "8000"]
