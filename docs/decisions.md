# Decisions and trade-offs

A running log. Each entry: what was decided, what else was considered, and why.
Fill these in as the project evolves; they are the material for interview questions like
"why didn't you just use a VLM?"

## 1. Hybrid instead of VLM-only

- **Decision:** an anomaly model (PatchCore) decides *whether* and *where*; the VLM explains *what*.
- **Alternatives:** VLM-only; VLM with few-shot references; supervised detector (YOLO).
- **Why:** _(fill with eval numbers: recall, false-alarm rate, cost per image)_

## 2. PatchCore over a supervised detector

- **Why:** trains on good images only. Real customers rarely have hundreds of labeled
  defects, but they always have good parts.
- **Trade-off:** no defect class out of the box, which is exactly the gap the VLM fills.

## 3. Skip the VLM when the anomaly score is low

- **Why:** most parts on a real line are good. Skipping the VLM on them cuts latency and
  API cost by roughly the good-part ratio.
- **Risk:** defects the anomaly model misses never reach the VLM. Tracked via recall.

## 4. "Uncertain" is a first-class verdict

- **Why:** in production, an uncertain result goes to a human instead of being forced into
  OK/defect. In the metrics it counts as not flagged, so it can't hide misses.

## 5. Structured JSON output, validated with Pydantic

- **Why:** downstream systems (MES, ticketing) need fields, not prose. Unparseable replies
  degrade to "uncertain" instead of failing the request.

## 6. Pin anomalib to 2.7.x

- **Decision:** `anomalib>=2.7,<3`, with `torch>=2.10` and `torchvision>=0.25`. The detector
  and training script were checked line by line against anomalib 2.7.0.
- **Alternatives:** a loose `anomalib>=2.0`; pinning an exact version.
- **Why:** anomalib's inference and export APIs move between releases (e.g. 2.7 exports to
  `<export_root>/weights/torch/model.pt`, reports `image_AUROC` / `pixel_AUROC` from
  `engine.test()`, and removed the legacy ONNX exporter, which pulls the torch floor up).
  A loose range let `pip` pick an untested version; an exact pin would block patch releases.
  The `<3` cap is where the next breaking change is expected. We export with
  `ExportType.TORCH`, so the ONNX removal does not affect us. Bump deliberately and re-verify.

## 7. Require `TRUST_REMOTE_CODE=1` explicitly

- **Decision:** `PatchCoreDetector` refuses to load a model unless `TRUST_REMOTE_CODE=1` is in
  the process environment, with an error that says why. The code never sets it.
- **Alternatives:** set `os.environ["TRUST_REMOTE_CODE"] = "1"` inside the detector; load the
  checkpoint ourselves with `torch.load(weights_only=True)`.
- **Why:** anomalib's `TorchInferencer` loads `model.pt` with `torch.load(weights_only=False)`,
  i.e. it unpickles arbitrary code. Turning that on silently would hide a real risk behind a
  convenience. `weights_only=True` would mean re-implementing anomalib's model loading. Our own
  check fails before importing anomalib, so the error is fast and specific. Note that
  pydantic-settings reads `.env` without exporting it, so the variable must reach `os.environ`
  (docker compose `env_file`, a shell export, or `uvicorn --env-file .env`).

## 8. Dataset comes from the user's Google Drive, not a download URL

- **Decision:** the Colab notebook reads the official per-category `.tar.xz` archives from
  `DRIVE_DATA_DIR` in the user's Drive. A fallback cell accepts links pasted from the official
  MVTec download form (`SCREW_URL`, `CARPET_URL`). No URLs are stored in the repo.
- **Alternatives:** hardcode the MVTec download URLs; use a Kaggle or Hugging Face mirror.
- **Why:** MVTec AD is CC BY-NC-SA 4.0 and distributed through a form, so fixed links and
  unofficial mirrors are both licence and reliability problems. Drive survives Colab sessions,
  so each archive is downloaded only once. Archives are extracted with `tarfile`'s `data` filter,
  and the notebook checks the `train/good`, `test`, `ground_truth` layout before training.
  Trained models go back to Drive (`DRIVE_MODELS_DIR`) and to a downloadable zip.
