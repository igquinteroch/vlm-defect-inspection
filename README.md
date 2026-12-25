# VLM Defect Inspection

**Visual quality inspection that finds the defect *and* explains it.**
An anomaly detection model localizes what looks wrong; a vision-language model turns it into
a report an operator can act on: defect type, location, severity.

<!-- TODO: 30-second GIF of the demo here -->

## The problem

Manual visual inspection is slow and inconsistent. Classic computer vision catches anomalies
but only outputs a score and a heatmap, which operators can't act on directly. General-purpose
VLMs write reports an operator can use, but it is not obvious how many defects they miss or invent.

This project tests a simple question: **does combining the two beat either one alone?**

## Results

562 VisA boards never used for tuning (280 defective, 282 good), four product lines, run once. The
configurations were [declared before the run](docs/decisions.md). The client's targets are recall of at
least 98% with at most 5% false alarms.

**A false alarm is work, not scrap.** Every `defect` or `uncertain` board goes to an operator who confirms or
rejects it, so a good board that is flagged costs a second look and is not thrown away. The last two columns
measure that workload: the share of good boards sent to review, and the share of all boards if 1% arrive
defective *(assumed, as in the [client brief](docs/client-brief.md))*.

| Mode | Model | Recall (95% CI) | False alarms | Type match | Boards sent to the VLM | Cost per board | Recall if "uncertain" is reviewed | Good boards sent to review | All boards sent to review, at 1% defective |
|---|---|---|---|---|---|---|---|---|---|
| `patchcore_only` | – | 95.7% (93%–98%) | 34.4% | – | 0% | $0.0000 | 95.7% | 34.4% | 35.0% |
| `vlm_only` | Sonnet 5.6 | 97.5% (95%–99%) | 4.3% | 93.0% | 100% | $0.0081 | 97.9% | 4.3% | 5.2% |
| `vlm_fewshot` | Sonnet 5.6 | 99.6% (98%–100%) | 12.1% | 95.7% | 100% | $0.0078 | 99.6% | 13.1% | 14.0% |
| `hybrid` | Sonnet 5.6 | 93.2% (90%–96%) | 1.1% | 94.6% | 65% | $0.0062 | 93.2% | 1.4% | 2.3% |
| `hybrid` (secondary) | Opus 5.6 | 94.6% (91%–97%) | 2.5% | 95.1% | 65% | $0.0118 | 94.6% | 2.8% | 3.8% |

**Key findings**

- **No mode meets both targets over the four boards.** `vlm_fewshot` misses 1 defect in 280 but flags 12.1% of good boards.
  `vlm_only` stays under 5% false alarms and falls 2 defects short of 98% recall. Single boards do pass:
  `vlm_fewshot` on `pcb1`, `vlm_only` and `hybrid` on `pcb3`, with only 70 defects each.
- **Combining the two did not beat the VLM alone on recall.** `hybrid` has the fewest false alarms (1.1%)
  and the lowest cost of the VLM modes, but it misses 19 defects: PatchCore discards 12 before the VLM sees
  them, and the VLM rejects 7 that PatchCore had flagged.
- **The threshold did not hold on new boards.** It caught every defect in calibration (30 per line) and
  95.7% here; on `pcb2`, 88.6%.
- **PatchCore alone is not enough:** 34.4% false alarms at the high-recall threshold, 5.7% at anomalib's
  default, where recall drops to 86.4%.
- **The app uses `vlm_fewshot` by default, with human review of flagged boards.** Operators would look at
  about 14 of every 100 boards instead of all of them, and an escaped defect costs more than a second look.
  `hybrid` stays available per product line: it sends about 2 of every 100 to review, but misses more
  defects ([decision 20](docs/decisions.md)).

<details>
<summary>Results per board</summary>

| Board | Mode | Model | Recall (95% CI) | False alarms | Type match | Boards sent to the VLM | Cost per board | Recall if "uncertain" is reviewed |
|---|---|---|---|---|---|---|---|---|
| pcb1 | `patchcore_only` | – | 94.3% (86%–98%) | 17.1% | – | 0% | $0.0000 | 94.3% |
| pcb1 | `vlm_only` | Sonnet 5.6 | 95.7% (88%–99%) | 1.4% | 97.0% | 100% | $0.0078 | 97.1% |
| pcb1 | `vlm_fewshot` | Sonnet 5.6 | 98.6% (92%–100%) | 4.3% | 97.1% | 100% | $0.0074 | 98.6% |
| pcb1 | `hybrid` | Sonnet 5.6 | 90.0% (81%–95%) | 0.0% | 98.4% | 56% | $0.0051 | 90.0% |
| pcb1 | `hybrid` (secondary) | Opus 5.6 | 94.3% (86%–98%) | 0.0% | 100.0% | 56% | $0.0101 | 94.3% |
| pcb2 | `patchcore_only` | – | 88.6% (79%–94%) | 24.3% | – | 0% | $0.0000 | 88.6% |
| pcb2 | `vlm_only` | Sonnet 5.6 | 98.6% (92%–100%) | 8.6% | 97.1% | 100% | $0.0084 | 98.6% |
| pcb2 | `vlm_fewshot` | Sonnet 5.6 | 100.0% (95%–100%) | 15.7% | 98.6% | 100% | $0.0079 | 100.0% |
| pcb2 | `hybrid` | Sonnet 5.6 | 87.1% (77%–93%) | 0.0% | 98.4% | 56% | $0.0055 | 87.1% |
| pcb2 | `hybrid` (secondary) | Opus 5.6 | 88.6% (79%–94%) | 4.3% | 100.0% | 56% | $0.0104 | 88.6% |
| pcb3 | `patchcore_only` | – | 100.0% (95%–100%) | 85.9% | – | 0% | $0.0000 | 100.0% |
| pcb3 | `vlm_only` | Sonnet 5.6 | 98.6% (92%–100%) | 2.8% | 100.0% | 100% | $0.0078 | 98.6% |
| pcb3 | `vlm_fewshot` | Sonnet 5.6 | 100.0% (95%–100%) | 15.5% | 100.0% | 100% | $0.0079 | 100.0% |
| pcb3 | `hybrid` | Sonnet 5.6 | 98.6% (92%–100%) | 2.8% | 100.0% | 93% | $0.0090 | 98.6% |
| pcb3 | `hybrid` (secondary) | Opus 5.6 | 95.7% (88%–99%) | 4.2% | 100.0% | 93% | $0.0172 | 95.7% |
| pcb4 | `patchcore_only` | – | 100.0% (95%–100%) | 9.9% | – | 0% | $0.0000 | 100.0% |
| pcb4 | `vlm_only` | Sonnet 5.6 | 97.1% (90%–99%) | 4.2% | 77.9% | 100% | $0.0086 | 97.1% |
| pcb4 | `vlm_fewshot` | Sonnet 5.6 | 100.0% (95%–100%) | 12.7% | 87.1% | 100% | $0.0080 | 100.0% |
| pcb4 | `hybrid` | Sonnet 5.6 | 97.1% (90%–99%) | 1.4% | 82.4% | 55% | $0.0051 | 97.1% |
| pcb4 | `hybrid` (secondary) | Opus 5.6 | 100.0% (95%–100%) | 1.4% | 81.4% | 55% | $0.0095 | 100.0% |

</details>

<details>
<summary>Threshold sensitivity (Sonnet 5.6, same VLM replies reused)</summary>

| Calibration recall target | Mode | Recall | False alarms | Boards sent to the VLM | Cost per board | Recall if "uncertain" is reviewed |
|---|---|---|---|---|---|---|
| 98% (main) | `patchcore_only` | 95.7% | 34.4% | 0% | $0.0000 | 95.7% |
| 98% (main) | `hybrid` | 93.2% | 1.1% | 65% | $0.0062 | 93.2% |
| 95% | `patchcore_only` | 93.9% | 17.7% | 0% | $0.0000 | 93.9% |
| 95% | `hybrid` | 91.4% | 0.7% | 56% | $0.0052 | 91.4% |
| 90% | `patchcore_only` | 89.3% | 10.3% | 0% | $0.0000 | 89.3% |
| 90% | `hybrid` | 86.8% | 0.7% | 50% | $0.0045 | 86.8% |
| 80% | `patchcore_only` | 82.1% | 4.3% | 0% | $0.0000 | 82.1% |
| 80% | `hybrid` | 80.0% | 0.4% | 43% | $0.0038 | 80.0% |
| anomalib's 0.5 | `patchcore_only` | 86.4% | 5.7% | 0% | $0.0000 | 86.4% |
| anomalib's 0.5 | `hybrid` | 84.3% | 0.4% | 46% | $0.0041 | 84.3% |

`hybrid` per board:

| Board | Calibration recall target | Recall | False alarms | Boards sent to the VLM | Cost per board | Recall if "uncertain" is reviewed |
|---|---|---|---|---|---|---|
| pcb1 | 98% (main) | 90.0% | 0.0% | 56% | $0.0051 | 90.0% |
| pcb1 | 95% | 90.0% | 0.0% | 56% | $0.0051 | 90.0% |
| pcb1 | 90% | 88.6% | 0.0% | 53% | $0.0048 | 88.6% |
| pcb1 | 80% | 80.0% | 0.0% | 46% | $0.0041 | 80.0% |
| pcb1 | anomalib's 0.5 | 90.0% | 0.0% | 56% | $0.0051 | 90.0% |
| pcb2 | 98% (main) | 87.1% | 0.0% | 56% | $0.0055 | 87.1% |
| pcb2 | 95% | 85.7% | 0.0% | 54% | $0.0051 | 85.7% |
| pcb2 | 90% | 72.9% | 0.0% | 38% | $0.0032 | 72.9% |
| pcb2 | 80% | 70.0% | 0.0% | 36% | $0.0030 | 70.0% |
| pcb2 | anomalib's 0.5 | 72.9% | 0.0% | 38% | $0.0032 | 72.9% |
| pcb3 | 98% (main) | 98.6% | 2.8% | 93% | $0.0090 | 98.6% |
| pcb3 | 95% | 95.7% | 2.8% | 64% | $0.0059 | 95.7% |
| pcb3 | 90% | 95.7% | 2.8% | 61% | $0.0056 | 95.7% |
| pcb3 | 80% | 87.1% | 1.4% | 47% | $0.0042 | 87.1% |
| pcb3 | anomalib's 0.5 | 84.3% | 1.4% | 43% | $0.0039 | 84.3% |
| pcb4 | 98% (main) | 97.1% | 1.4% | 55% | $0.0051 | 97.1% |
| pcb4 | 95% | 94.3% | 0.0% | 50% | $0.0046 | 94.3% |
| pcb4 | 90% | 90.0% | 0.0% | 47% | $0.0043 | 90.0% |
| pcb4 | 80% | 82.9% | 0.0% | 43% | $0.0040 | 82.9% |
| pcb4 | anomalib's 0.5 | 90.0% | 0.0% | 47% | $0.0043 | 90.0% |

</details>

Half of these boards are defective; on a real line almost none are, so cost per board and VLM calls would be
lower for `hybrid`. `vlm_fewshot` relies on prompt caching of the reference images, so its cost per
board depends on the pace: about $0.018 for the first board of a run, which writes the cache, and about $0.007
for the next ones. The cache lasts five minutes without use. Without caching, every board would cost about
$0.016.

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
| `patchcore_only` | Nothing: the anomaly score alone decides (baseline) |
| `vlm_only` | The raw image |
| `vlm_fewshot` | Reference images of good parts + the image |
| `hybrid` | The image with the flagged region outlined + a zoomed crop |

See [`docs/decisions.md`](docs/decisions.md) for the trade-offs behind each choice and
[`docs/client-brief.md`](docs/client-brief.md) for the (fictional) client scenario.

## Web app

Three places: **Try it** (12 sample boards, a live run with Claude, or your own photo), **Operations** (review queue
and dashboard) and **How it was evaluated**. In English and Spanish, with a light and a dark theme. The model
writes its reports in English, as it was evaluated; the stored ones have a Spanish translation next to the original. An ⓘ
explains each technical term. Everything except the live run works without a backend:

```bash
cd web && npm install
npm run dev                     # localhost:3000
```

If the API is running at `localhost:8000`, live runs turn on, and Operations shows its data together with batch upload
and Settings (in the public demo those need the administration token). Any other address goes in
`NEXT_PUBLIC_API_URL`, and the API must allow the site in `INSPECTOR_CORS_ORIGINS`.

| Command in `web/` | What it does |
|---|---|
| `npm run lint`, `npm run format`, `npm run typecheck` | Static checks, also in CI |
| `npm run test:e2e` | Playwright on desktop and phone sizes (first `npx playwright install chromium`) |
| `npm run screenshots` | Every screen in both sizes, themes and languages, in `web/screenshots/` |
| `npm run generate` | Typed client from `openapi.json` |

After changing the API, run `python -m scripts.export_openapi` and `npm run generate`. To refresh the demo, run the
API with the demo data loaded and `python -m scripts.export_demo_snapshot`. It keeps the Spanish translations of the reports
that did not change; `python -m scripts.translate_reports` translates the new ones (paid, `--dry-run` shows how many).

## Quickstart

Runs with mock backends: no GPU and no API key needed.

```bash
docker compose up --build       # Postgres + API; creates the tables and the four product lines
curl -F image=@board.jpg -F product_line_id=pcb1 localhost:8000/api/v1/inspections
```

Interactive API docs at `localhost:8000/docs`.

### Full setup

```bash
pip install -e ".[dev,vlm]"
cp .env.example .env            # set INSPECTOR_VLM_BACKEND=anthropic and your API key

# 1. Get the PatchCore models for VisA pcb1-pcb4 (0.6 GB), either published...
pip install -e ".[anomaly]"
python scripts/download_models.py --repo-id igquinteroch/patchcore-visa-pcb
#    ...or trained by you. Downloads the dataset (1.9 GB) to data/visa if missing.
#    GPU recommended: see notebooks/train_patchcore_colab.ipynb
python scripts/train_patchcore.py --coreset-ratio 0.01
python scripts/select_model.py --coreset-ratio 0.01   # the version the app and evals will use
# 2. Reference images for few-shot mode (from train/good only; needs data/visa)
python scripts/make_references.py
# 3. Database, with the configuration evaluated above
docker compose up -d db
python -m inspector.db.migrate
python -m inspector.db.seed
# 4. Optional: past inspections from the evaluation, for the dashboard and the review queue
#    (needs results/ and data/visa)
python -m scripts.import_demo
# 5. Run the API with INSPECTOR_ANOMALY_BACKEND=patchcore and TRUST_REMOTE_CODE=1 in .env
uvicorn inspector.api.main:app --reload --env-file .env
```

To run the real models in Docker, build with `EXTRAS=vlm,anomaly docker compose build api`.

## API

| Group | Endpoints under `/api/v1` |
|---|---|
| Inspect | `POST /inspections`, then `POST /inspections/{id}/heatmap` for flagged boards; `POST /inspections/{id}/retry` |
| History | `GET /inspections` (filters and pages), `/inspections/export.csv`, `/inspections/{id}`, its `/image` and `/heatmap` |
| Review | `GET /reviews/pending`, `POST /inspections/{id}/review` |
| Batches | `POST /batches`, `GET /batches`, `GET /batches/{id}` |
| Metrics | `GET /metrics/summary`, `/metrics/defect-types`, `/metrics/trend` |
| Product lines | `GET /product-lines`, `GET` and `PATCH /product-lines/{id}`, and its `/references` |

- Each product line has its own mode, threshold, defect catalog and reference images.
- `defect`, `uncertain` and failed boards go to the review queue. The verdict does not wait for their heatmap, which
  has its own request ([decision 38](docs/decisions.md)). `hybrid` needs PatchCore first. The operator's
  decision is final and is stored as a label.
- Batches have no background work: the client sends one board per request
  ([why](docs/decisions.md)).

The demo data keeps the evaluation's real results, false alarms included. Its dates and operator decisions
are simulated, and it is marked `source=demo`.

### Run the evals

```bash
set -a; source .env; set +a                                  # real backends and API key
python scripts/choose_thresholds.py                          # only after retraining; no VLM calls
python -m evals.run_eval --split calibration --per-class 5 --max-cost-usd 1   # while tuning
python -m evals.estimate results/<calibration run>           # expected calls and cost
python -m evals.run_eval --max-cost-usd 20                   # reported numbers
python -m evals.run_eval --resume results/<run> --max-cost-usd 20   # continue without paying twice
```

30% of the test images calibrate the detector's threshold and are excluded from the results in every
mode ([why](docs/decisions.md)). For folders in MVTec AD layout, add `--dataset mvtec --data <path>
--categories <names>` to the training, reference and eval commands.

Metrics: recall (defects caught), precision, false-alarm rate (good parts flagged),
review workload (boards an operator has to look at),
defect-type match, VLM calls, cost per board and latency. Every mode runs on the same seeded subset.

## Deploy

Vercel for the web app, Google Cloud Run for the API and PatchCore on CPU, Neon for Postgres and Cloud Storage for the
photos, almost entirely in their free tiers. A push to `main` deploys after the tests, with no stored keys.
[`docs/deploy.md`](docs/deploy.md) has every step, and [decisions 32 to 34](docs/decisions.md) the reasons.

## Project structure

```
src/inspector/
  anomaly/     PatchCore detector + mock
  vlm/         VLM client, prompts, JSON parsing
  regions.py   heatmap → bbox → outline/crop
  catalog.py   defect types and good-board description per product line
  pipeline.py  the four inspection modes
  db/          tables, migrations and seed
  storage/     photos and heatmaps: local folder or Google Cloud Storage
  services/    inspections, review and metrics
  api/         FastAPI service
evals/         metrics and the comparison runner
scripts/       training, data prep, demo data and its snapshot
web/           Next.js app
deploy/        production image and settings for Cloud Run
docs/          decisions, client brief and deploy guide
```

## Limitations

- No user accounts. As a public demo, visitors only read demo boards and inspect a few a day, and one shared token
  opens the rest ([decision 33](docs/decisions.md)). Without `INSPECTOR_PUBLIC_DEMO`, the API is open.
- Evaluated on VisA, a clean lab dataset. Real lines bring lighting changes, motion blur
  and part variation.
- One anomaly model per product category; a new product needs a few dozen good images first.
- If the backend was asleep, the first live verdict takes up to about 40 s and its heatmap about 100 s. It scales to zero
  to cost nothing: a new instance needs 5.5 to 7.1 s to start, and then the verdict took 27 to 32 s and the heatmap 81 to
  92 s (3 cold starts). The load begins when the visitor chooses a sample or opens the upload, so whoever takes a
  while waits less. A line in `hybrid` waits for PatchCore before the verdict. Later inspections take a few
  seconds, and the stored results never wait ([decisions 35 and 38](docs/decisions.md)).
- VLM output is not repeatable: 1 of 69 replies changed its verdict when repeated
  ([decision 16](docs/decisions.md)). Reported numbers come from a single run.

## Data and license

Code: MIT. Data: [VisA](https://github.com/amazon-science/spot-diff) by Amazon, licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Zou, Y., Jeong, J., Pemula, L., Zhang, D.,
& Dabeer, O. (2022). *SPot-the-Difference Self-supervised Pre-training for Anomaly Detection and
Segmentation*. ECCV 2022. The photos in `web/public/demo/` are reduced copies:
see [ATTRIBUTION.md](web/public/demo/ATTRIBUTION.md).
