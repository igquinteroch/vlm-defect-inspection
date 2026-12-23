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
| pcb1 | vlm_only | – | – | – | – | – |
| pcb1 | vlm_fewshot | – | – | – | – | – |
| pcb1 | hybrid | – | – | – | – | – |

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

See [`docs/decisions.md`](docs/decisions.md) for the trade-offs behind each choice and
[`docs/client-brief.md`](docs/client-brief.md) for the (fictional) client scenario.

## Quickstart

Runs with mock backends: no GPU and no API key needed.

```bash
docker compose up --build
curl -F image=@part.png -F category=pcb1 -F mode=hybrid localhost:8000/inspect
```

Interactive API docs at `localhost:8000/docs`.

### Full setup

```bash
pip install -e ".[dev,vlm,demo]"
cp .env.example .env            # set INSPECTOR_VLM_BACKEND=anthropic and your API key

# 1. Get the PatchCore models for VisA pcb1-pcb4 (0.6 GB), either published...
pip install -e ".[anomaly]"
python scripts/download_models.py --repo-id <hf-user>/patchcore-visa-pcb
#    ...or trained by you. Downloads the dataset (1.9 GB) to data/visa if missing.
#    GPU recommended: see notebooks/train_patchcore_colab.ipynb
python scripts/train_patchcore.py --coreset-ratio 0.01
python scripts/select_model.py --coreset-ratio 0.01   # the version the app and evals will use
# 2. Reference images for few-shot mode (from train/good only; needs data/visa)
python scripts/make_references.py
# 3. Run the API with INSPECTOR_ANOMALY_BACKEND=patchcore and TRUST_REMOTE_CODE=1, then the demo
uvicorn inspector.api.main:app --reload --env-file .env
python demo/app.py
```

### Run the evals

```bash
python -m evals.run_eval --limit 50               # reported numbers
python -m evals.run_eval --split calibration      # while tuning prompts or thresholds
```

30% of the test images calibrate the detector's threshold and are excluded from the results in every
mode ([why](docs/decisions.md)). For folders in MVTec AD layout, add `--dataset mvtec --data <path>
--categories <names>` to the training, reference and eval commands.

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

- Evaluated on VisA, a clean lab dataset. Real lines bring lighting changes, motion blur
  and part variation.
- One anomaly model per product category; a new product needs a few dozen good images first.
- VLM output is non-deterministic even at temperature 0; results are averaged over runs.

## Data and license

Code: MIT. Data: [VisA](https://github.com/amazon-science/spot-diff) by Amazon, licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Zou, Y., Jeong, J., Pemula, L., Zhang, D.,
& Dabeer, O. (2022). *SPot-the-Difference Self-supervised Pre-training for Anomaly Detection and
Segmentation*. ECCV 2022.
