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

## 8. Dataset comes from the user's Google Drive, not a download URL (superseded by #9)

- **Decision:** the Colab notebook reads the official per-category `.tar.xz` archives from
  `DRIVE_DATA_DIR` in the user's Drive. A fallback cell accepts links pasted from the official
  MVTec download form (`SCREW_URL`, `CARPET_URL`). No URLs are stored in the repo.
- **Alternatives:** hardcode the MVTec download URLs; use a Kaggle or Hugging Face mirror.
- **Why:** MVTec AD is CC BY-NC-SA 4.0 and distributed through a form, so fixed links and
  unofficial mirrors are both licence and reliability problems. Drive survives Colab sessions,
  so each archive is downloaded only once. Archives are extracted with `tarfile`'s `data` filter,
  and the notebook checks the `train/good`, `test`, `ground_truth` layout before training.
  Trained models go back to Drive (`DRIVE_MODELS_DIR`) and to a downloadable zip.

## 9. VisA circuit boards instead of MVTec AD

- **Decision:** train and evaluate on VisA `pcb1`-`pcb4`. MVTec-style folders are still supported with
  `--dataset mvtec`. The notebook downloads VisA from its official S3 URL and checks the hash; Drive
  only stores trained models.
- **Alternatives:** stay on MVTec AD (`screw`, `carpet`); use all 12 VisA categories.
- **Why:**
  - *License:* VisA is CC BY 4.0, so its images can appear in a public demo with attribution. MVTec AD
    is CC BY-NC-SA 4.0 (non-commercial). anomalib 2.7's docstring lists VisA as CC BY-NC-SA too, but
    the dataset's own repository and `LICENSE-DATASET` file say CC BY 4.0, and we follow the source.
  - *Complexity:* populated boards have many components and several defect types, some at once. That is
    closer to a real inspection problem than a single screw or a texture.
  - *Client scenario:* the four boards map directly to the client's product lines.
- **Consequences:** anomalib puts every VisA defect in one `bad` folder, so defect types come from the
  raw `image_anno.csv`, matched by file name. 56 of the 100 defective `pcb4` boards have several types.
  A report names one type, so `type_match` counts a match with **any** of the real ones.
- **Limit:** `type_match` compares words. VisA's labels are terse ("melt", "bent"), so a correct answer
  in other words ("excess solder") counts as a miss. Planned for Phase 2: a defect catalog per product
  line that the VLM must choose from, which replaces the word comparison.

## 10. Calibrate on 30% of the test images and never evaluate on them

- **Problem:** PatchCore outputs a distance, not a decision. By default anomalib uses the test set as
  its validation set, and there it picks the threshold with the best F1 and the range used to normalize
  scores. The hybrid mode would then be scored on the same images its threshold was tuned on, which
  inflates its recall and precision while the VLM-only modes get no such help.
- **Decision:** reserve 30% of each category's test images for calibration. The split is stratified by
  defect type with a fixed seed (42) and saved as `models/<category>/calibration_split.json`. The evals
  read that file, exclude those images in **all three modes**, and fail if it is missing.
  - *Stratification:* many `pcb4` label combinations appear once, so we balance each defect type
    (iterative stratification, rarest type first) rather than exact combinations.
  - *AUROC:* does not depend on a threshold, so it is reported on the **full** test split and stays
    comparable with papers. Recall, precision, false alarms, type match, latency and cost use only the
    other 70%. AUROC is computed on an order-preserving rescale of the raw scores, because anomalib's
    normalization clips them to [0, 1] and torchmetrics applies a sigmoid to anything outside it.
- **Rule:** any pipeline tuning uses the calibration images only (`run_eval --split calibration`). That
  covers thresholds, crop padding, reference selection and **VLM prompt iteration in Phase 2**. The
  evaluation images are for reported numbers, never for choosing between variants.
- **Few-shot references** come only from `train/good`. `make_references.py` reads no other folder, and
  the evals reject a reference that is not a copy of a `train/good` image.
- **Alternatives:** use the full test set and disclose the bias; calibrate on synthetic defects or on
  good images only, which keeps every test image but sets the threshold without real defects.
- **Cost:** 140-141 images per board to evaluate instead of 200-201, with 70 defects instead of 100, so
  confidence intervals are wider and one missed defect moves recall by 1.4 points. Rare types get very
  thin: `pcb4` has 8 "burnt" boards, 2 for calibration and 6 for evaluation. The threshold itself also
  rests on only 60 images.

## 11. Export the model with the same resize used in training

- **Problem:** anomalib 2.7 fits and calibrates PatchCore with an antialiased resize, but exports the
  model with antialiasing turned off. VisA photos are large, so the two give different inputs and the
  scores drift past the calibrated threshold.
- **Evidence:** on a small `pcb4` model (60 training images), in a 40-image evaluation sample, false
  alarms were 56% through the exported model against 4% through the training path. With the fix both
  paths give the same scores.
- **Decision:** `train_patchcore.py` replaces the export transform with the training one before
  exporting, so `model.pt` is correct for anyone who loads it.
- **Alternatives:** resize in `PatchCoreDetector`, which would leave the published models wrong for
  other users.
- **Trade-off:** relies on an anomalib attribute (`pre_processor.export_transform`); re-check it when
  bumping the version.

## 12. Deploy PatchCore with a coreset ratio of 0.01

- **Status:** decided with the benchmark from the Colab notebook (results below).
- **Question:** the coreset ratio is the share of training patches PatchCore keeps in its memory bank.
  It drives model size, RAM and latency on Cloud Run's CPU, and may cost accuracy.
- **Options:** 0.1 (anomalib's default) or 0.01, trained for all four boards. The service may hold all four at once.
- **Rule, fixed before seeing the results:** average the calibration AUROC of the four boards and
  choose **0.01 unless it loses more than 0.01 on average against 0.1**. Image and pixel AUROC are
  checked separately and a loss in either one counts, because the heatmap decides which region the VLM
  sees. We use the **calibration** AUROC since choosing a ratio is tuning (#10); the full-test AUROC is
  reported but not used to choose.
- **Why an average and a margin:** coreset selection is random. Four identical unseeded runs of a small
  `pcb4` model (60 training images, ratio 0.01) gave calibration image AUROCs of 0.904, 0.930, 0.938
  and 0.938, a spread of 0.03, and pixel AUROCs between 0.961 and 0.968. A gap of that size on one board
  can be noise. Averaging four boards reduces it, and the margin keeps a tiny difference from deciding.
  Models trained on ~900 images should vary less, but we have not measured it.
- **Seed:** training now uses seed 42 (`seed_everything` plus deterministic cuDNN), stored in each
  `metrics.json`. We skip `torch.use_deterministic_algorithms` because it can slow training down. This
  makes runs repeatable; it does not remove the noise, since a seed is still one random draw per ratio.
- **Measured by** `scripts/benchmark_models.py`: AUROC, file size, peak RAM (including all boards loaded
  in one process) and median CPU latency with two threads. Latency must be confirmed on Cloud Run.
- **Results** (full training, seed 42, benchmark run on Colab's CPU; `all` = average AUROC and latency,
  total size, and peak RAM with the four boards loaded in one process):

  | Category | Coreset | Image AUROC (calibration) | Pixel AUROC (calibration) | Image AUROC (full test) | Pixel AUROC (full test) | model.pt (MB) | Peak RAM (MB) | CPU latency (ms/image) |
  |---|---|---|---|---|---|---|---|---|
  | pcb1 | 0.1 | 0.9033 | 0.9951 | 0.9360 | 0.9962 | 638 | 2341 | 4732 |
  | pcb2 | 0.1 | 0.8889 | 0.9849 | 0.9276 | 0.9819 | 636 | 2336 | 4515 |
  | pcb3 | 0.1 | 0.8744 | 0.9786 | 0.9337 | 0.9810 | 638 | 2338 | 4330 |
  | pcb4 | 0.1 | 0.9644 | 0.9813 | 0.9888 | 0.9842 | 638 | 2337 | 4455 |
  | pcb1 | 0.01 | 0.9189 | 0.9921 | 0.9486 | 0.9950 | 149 | 1348 | 699 |
  | pcb2 | 0.01 | 0.9044 | 0.9842 | 0.9299 | 0.9792 | 149 | 1344 | 737 |
  | pcb3 | 0.01 | 0.8878 | 0.9789 | 0.9489 | 0.9799 | 149 | 1348 | 721 |
  | pcb4 | 0.01 | 0.9589 | 0.9775 | 0.9873 | 0.9808 | 149 | 1345 | 709 |
  | all (4) | 0.1 | 0.9078 | 0.9850 | 0.9465 | 0.9858 | 2549 | 4206 | 4508 |
  | all (4) | 0.01 | 0.9175 | 0.9832 | 0.9537 | 0.9837 | 597 | 1759 | 716 |

- **Decision: deploy 0.01.** Against 0.1, its average calibration AUROC is 0.0097 higher for images and
  0.0018 lower for pixels, so neither one loses more than the 0.01 margin. In exchange it is 4.3 times
  smaller, needs 2.4 times less RAM and is 6.3 times faster on CPU.
- **What this does not show:** that 0.01 is more accurate. The image gain is within the noise we saw
  between runs, and `pcb4` goes the other way. The claim is that we found no meaningful loss.
- **Consequence for Cloud Run:** the four boards need about 1.8 GB before any request overhead, against
  4.2 GB at 0.1.
