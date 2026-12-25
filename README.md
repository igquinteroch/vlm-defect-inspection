# VLM Defect Inspection

**AI looks at a photo of a circuit board and tells you, in plain words, what is wrong and where.** A person always has
the last word.

### [▶ Try the live demo](https://vlm-defect-inspection.vercel.app)

Python · FastAPI · PatchCore · Claude · Next.js · Postgres · Google Cloud Run · Vercel

[![Choosing sample boards in the demo: the photo with its heatmap, the AI's verdict and what the board really has](docs/assets/demo.gif)](https://vlm-defect-inspection.vercel.app)

## Results

Measured once, on 562 board photos that were never used to tune the system:

| **279 of 280** | **$0.008** | **14 of 100** |
|:---:|:---:|:---:|
| defects caught | AI cost per board | boards a person still checks* |

Today the client, a **fictional** supplier of electronics for cars and medical devices, inspects every board by hand.

<sub>* Assuming 1 in 100 boards arrives defective. Most of those 14 are good boards flagged by mistake (12% of good boards).</sub>

## How it works

```mermaid
flowchart LR
    A[Photo of<br/>the board] --> B[Vision-language model<br/>compares it with<br/>2 photos of good boards]
    B -->|OK| C[Board passes]
    B -->|Defect or uncertain| D[Review queue:<br/>AI report + heatmap]
    P[PatchCore<br/>draws a heatmap] -.->|visual aid| D
    D --> E[A person decides]
```

- **The vision-language model** (Claude Sonnet 5.6) gives the verdict and writes the report: type of defect, location and
  severity.
- **PatchCore**, an anomaly detection model trained only on good boards, colours the areas that look unusual. It helps the
  person and never changes the verdict.
- **The person's decision** is final, and is stored as a label.

## What was evaluated

The project started with a hypothesis: PatchCore finds the suspicious boards, the language model filters its false alarms,
and together they beat either one alone. Four modes were compared on the same boards, 280 defective and 282 good. The client's
targets were at least 98% of defects caught and at most 5% false alarms.

| Mode | Defects caught | False alarms | Cost per board |
|---|---|---|---|
| PatchCore alone | 95.7% | 34.4% | – |
| Claude alone | 97.5% | **4.3%** ✓ | $0.0081 |
| **Claude with examples of good boards** (used in the app) | **99.6%** ✓ | 12.1% | $0.0078 |
| Hybrid: PatchCore, then Claude | 93.2% | **1.1%** ✓ | $0.0062 |

**The hybrid did not win.** It almost eliminated false alarms, but missed 19 defects: PatchCore discarded 12 before Claude
could see them, and Claude rejected 7 more. No mode met both targets, so the app uses the one that misses the fewest defects and
sends every board it stops to a person.

More: [results by board and method](https://vlm-defect-inspection.vercel.app/evaluation) ·
[full evaluation](docs/decisions.md#19-final-evaluation-configurations-declared-before-running-it) ·
[all 40 design decisions](docs/decisions.md) · [client brief](docs/client-brief.md)

## Architecture

```mermaid
flowchart LR
    U[Browser] --> V[Web app<br/>Next.js on Vercel]
    U --> R[API<br/>FastAPI + PatchCore<br/>on Cloud Run]
    R --> C[Claude API]
    R --> N[(Neon<br/>Postgres)]
    R --> G[(Cloud Storage<br/>photos)]
    H[Hugging Face<br/>PatchCore models] -.->|image build| R
```

| Part | Built with |
|---|---|
| Web app | Next.js, TypeScript and Tailwind on Vercel. In English and Spanish. Stored results work without the API |
| API | FastAPI, SQLAlchemy and Alembic in Docker on Google Cloud Run, on CPU and scaling to zero |
| Data | Postgres on Neon, photos in Cloud Storage |
| Models | Claude API, and PatchCore (anomalib) trained on Colab and [published on Hugging Face](https://huggingface.co/igquinteroch/patchcore-visa-pcb) |
| CI/CD | GitHub Actions: tests on SQLite and Postgres, browser and accessibility tests, and a deploy [without stored keys](docs/decisions.md#34-deploys-from-github-actions-without-keys) |

The public demo has [limits on use, spending and stored photos](docs/decisions.md#33-a-public-demo-that-cannot-be-used-to-spend-money-or-publish-images).

## Run it locally

No GPU or API key needed: the models are replaced by mocks.

```bash
docker compose up --build                  # API and Postgres, docs at localhost:8000/docs
# In another terminal. The web app also works on its own, with the stored results.
cd web && npm install && npm run dev       # localhost:3000
```

- [Development guide](docs/development.md): real models, tests, evaluation, API and project structure.
- [Deploy guide](docs/deploy.md): Google Cloud, Neon and Vercel, step by step.

## Known limitations

- **Laboratory photos.** VisA is clean and well lit. A factory adds lighting changes, blur and new kinds of defect, and
  these results cannot prove an escape rate in parts per million.
- **Cold start.** The API sleeps when nobody uses it. The first live verdict can then take about 40 seconds, and its heatmap
  about 100 ([why](docs/decisions.md#35-the-models-load-before-the-first-photo-arrives)). Stored results never wait.
- **Simulated history.** In Operations, the photos and the AI's results are real. The dates and the operators' past decisions
  are [simulated](docs/decisions.md#26-demo-data-real-results-simulated-history).
- **The heatmap can point to the wrong place,** and the AI [does not always give the same
  answer](docs/decisions.md#16-vlm-replies-are-not-repeatable) to the same photo.

**Next steps for production:** a pilot with photos from the real line, user accounts and roles, onboarding a new product
from photos of good boards, tuning with the operators' decisions, reports written in Spanish, and integration with the
plant's systems.

## Credits and license

- **Photos:** [VisA dataset](https://github.com/amazon-science/spot-diff) by Amazon,
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Zou et al., [*SPot-the-Difference Self-supervised Pre-training for
  Anomaly Detection and Segmentation*](https://arxiv.org/abs/2207.14315), ECCV 2022. Changes are listed in
  [ATTRIBUTION.md](web/public/demo/ATTRIBUTION.md).
- **Code:** [MIT](LICENSE).

Built by [Ignacio Quintero](https://igquinteroch.com)
