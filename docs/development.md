# Development guide

How to run every part of the project on your own machine. For a first look, the [README](../README.md#run-it-locally) is
enough. To put it in production, see [deploy.md](deploy.md).

## Full setup, with the real models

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
# 3. Database, with the evaluated configuration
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

## Tests

They use mock models and an in-memory database: no GPU, no API key and no cost.

```bash
pip install -e ".[dev]"
pytest
ruff check . && ruff format --check .
```

CI also runs them on Postgres: see [ci.yml](../.github/workflows/ci.yml). The web app has its own, below.

## Web app

`cd web && npm install && npm run dev` starts it at `localhost:3000`. Everything except the live run works without a
backend. If the API is running at `localhost:8000`, live runs turn on, and Operations shows its data together with batch upload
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
  has its own request ([decision 38](decisions.md#38-the-verdict-does-not-wait-for-the-heatmap)). `hybrid` needs PatchCore first. The operator's
  decision is final and is stored as a label.
- Batches have no background work: the client sends one board per request
  ([why](decisions.md#23-batches-without-background-work)).

The demo data keeps the evaluation's real results, false alarms included. Its dates and operator decisions
are simulated, and it is marked `source=demo`.

## Run the evals

```bash
set -a; source .env; set +a                                  # real backends and API key
python scripts/choose_thresholds.py                          # only after retraining; no VLM calls
python -m evals.run_eval --split calibration --per-class 5 --max-cost-usd 1   # while tuning
python -m evals.estimate results/<calibration run>           # expected calls and cost
python -m evals.run_eval --max-cost-usd 20                   # reported numbers
python -m evals.run_eval --resume results/<run> --max-cost-usd 20   # continue without paying twice
```

30% of the test images calibrate the detector's threshold and are excluded from the results in every
mode ([why](decisions.md#10-calibrate-on-30-of-the-test-images-and-never-evaluate-on-them)). For folders in MVTec AD layout, add `--dataset mvtec --data <path>
--categories <names>` to the training, reference and eval commands.

Metrics: recall (defects caught), precision, false-alarm rate (good parts flagged),
review workload (boards an operator has to look at),
defect-type match, VLM calls, cost per board and latency. Every mode runs on the same seeded subset.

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
docs/          decisions, client brief, development and deploy guides
```
