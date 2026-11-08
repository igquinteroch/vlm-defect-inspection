# VLM Defect Inspection

**Visual quality inspection that finds the defect *and* explains it.**
An anomaly detection model localizes what looks wrong; a vision-language model turns it into
a report an operator can act on: defect type, location, severity.

<!-- TODO: 30-second GIF of the demo here -->

## The problem

Manual visual inspection is slow and inconsistent. Classic computer vision catches anomalies
but only outputs a score and a heatmap, which operators can't act on directly. General-purpose
VLMs write great descriptions, but on their own they miss subtle defects and invent ones
that aren't there.

This project tests a simple question: **does combining the two beat either one alone?**

## Results

<!-- TODO: paste results/<run>/summary.md here -->

| Category | Mode | Recall | Precision | False alarms | Type match | p50 latency |
|---|---|---|---|---|---|---|
| screw | vlm_only | – | – | – | – | – |
| screw | vlm_fewshot | – | – | – | – | – |
| screw | hybrid | – | – | – | – | – |

**Key findings:** _(2–3 bullets once the evals are in)_

## How it works

```
image ──► PatchCore ──► score < threshold? ──yes──► OK (VLM skipped)
                │
                no
                ▼
         heatmap ► bbox ► [full image with outline, zoomed crop] ──► VLM ──► JSON report
```

| Mode | What the VLM sees |
|---|---|
| `vlm_only` | The raw image |
| `vlm_fewshot` | Reference images of good parts + the image |
| `hybrid` | The image with the flagged region outlined + a zoomed crop |

See [`docs/decisions.md`](docs/decisions.md) for the trade-offs behind each choice.

## Quickstart

Runs with mock backends: no GPU and no API key needed.

```bash
docker compose up --build
curl -F image=@part.png -F category=screw -F mode=hybrid localhost:8000/inspect
```

Interactive API docs at `localhost:8000/docs`.

### Full setup

```bash
pip install -e ".[dev,vlm,demo]"
cp .env.example .env            # set INSPECTOR_VLM_BACKEND=anthropic and your API key

# 1. Data: download MVTec AD and extract to data/mvtec_ad/
# 2. Train PatchCore per category (GPU recommended: Colab/Kaggle)
pip install -e ".[anomaly]"
python scripts/train_patchcore.py --data data/mvtec_ad --categories screw carpet
# 3. Reference images for few-shot mode
python scripts/make_references.py --data data/mvtec_ad --categories screw carpet
# 4. Run the API with INSPECTOR_ANOMALY_BACKEND=patchcore, then the demo
uvicorn inspector.api.main:app --reload
python demo/app.py
```

### Run the evals

```bash
python -m evals.run_eval --data data/mvtec_ad --categories screw carpet --limit 50
```

Metrics: recall (defects caught), precision, false-alarm rate (good parts flagged),
defect-type match, and latency. Every mode runs on the same seeded subset.

## Project structure

```
src/inspector/
  anomaly/     PatchCore detector + mock
  vlm/         VLM client, prompts, JSON parsing
  regions.py   heatmap → bbox → outline/crop
  pipeline.py  the three inspection strategies
  api/         FastAPI service
evals/         metrics and the comparison runner
scripts/       training and data prep
demo/          Gradio UI
docs/          decisions and trade-offs
```

## Limitations

- Evaluated on MVTec AD, a clean lab dataset. Real lines bring lighting changes, motion blur
  and part variation.
- One anomaly model per product category; a new product needs a few dozen good images first.
- VLM output is non-deterministic even at temperature 0; results are averaged over runs.

## Data and license

Code: MIT. MVTec AD is licensed CC BY-NC-SA 4.0 (non-commercial); it is not redistributed
here. Download it from the [MVTec website](https://www.mvtec.com/company/research/datasets/mvtec-ad).
