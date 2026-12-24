# Decisions and trade-offs

A running log. Each entry: what was decided, what else was considered, and why.
Fill these in as the project evolves; they are the material for interview questions like
"why didn't you just use a VLM?"

## 1. Hybrid instead of VLM-only

- **Decision:** an anomaly model (PatchCore) decides *whether* and *where*; the VLM explains *what*.
- **Alternatives:** VLM-only; VLM with few-shot references; supervised detector (YOLO).
- **Why (initial hypothesis):** PatchCore would find the defects cheaply and the VLM would remove its false
  alarms and explain the rest.
- **What the evaluation showed (#19): only half of it held.** The VLM removed 94 of PatchCore's 97 false alarms
  and cost per board fell 24% against `vlm_only`. But recall was **lower** than with the VLM alone (93.2%
  against 97.5%, and 99.6% with references), because defects PatchCore passes never reach the VLM.
- **When each one fits:** `hybrid` when false alarms or VLM cost dominate; `vlm_fewshot` when a missed defect is
  the worst outcome, as with this client. The product supports every mode.

## 2. PatchCore over a supervised detector

- **Why:** trains on good images only. Real customers rarely have hundreds of labeled
  defects, but they always have good parts.
- **Trade-off:** no defect class out of the box, which is exactly the gap the VLM fills.

## 3. Skip the VLM when the anomaly score is low

- **Why:** most parts on a real line are good. Skipping the VLM on them cuts latency and
  API cost by roughly the good-part ratio.
- **Risk:** defects the anomaly model misses never reach the VLM. **It happened:** 12 of the 19 defects the
  hybrid missed in the evaluation were skipped this way (#19).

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
  in other words ("excess solder") counts as a miss. Solved in #13 with a defect catalog per line.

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

## 13. A defect catalog per product line, and exact type matching

- **Decision:** each board has a fixed list of defect types: its VisA labels plus `other`
  (`src/inspector/catalog.py`). The API enforces the list through a JSON schema, in every mode that uses
  the VLM. `type_match` compares ids, and naming any of a board's real types counts. `other` is always a
  miss, because every VisA defect has a label. This replaces the word comparison described in #9.
- **Alternatives:** free text plus fuzzy matching, which failed correct answers in other words and could
  accept wrong ones; a second model as judge, which adds cost and another source of error.
- **Why:** a plant works with a closed list of defect codes, and an exact comparison is reproducible.
- **Descriptions** next to each id were written from calibration images only.
- **Limit:** some labels overlap (`dirt`, `extra` and `damage` on `pcb4`). The summary also stores the
  score of always answering the most common type, as a reference for `type_match`.

## 14. High-recall threshold for the hybrid, one per board

- **Decision, fixed before running the evaluation split:** for each board, use **the highest threshold
  that flags at least 98% of its defective calibration boards**. PatchCore then misses little and the VLM
  filters the false alarms. `scripts/choose_thresholds.py` applies the rule and writes
  `src/inspector/thresholds.json`; the threshold is rounded down to 3 decimals so that a small numeric
  difference between devices does not drop the board that defines it.
- **Alternatives:** anomalib's best-F1 threshold (0.5 after normalization), which weighs a missed defect
  the same as a false alarm; one threshold for all boards, although their scores behave differently.
- **Values** (calibration split, 30 defective and 30 good boards each):

  | Board | Threshold | Recall | Good boards flagged |
  |---|---|---|---|
  | pcb1 | 0.499 | 100% | 27% |
  | pcb2 | 0.421 | 100% | 37% |
  | pcb3 | 0.354 | 100% | 97% |
  | pcb4 | 0.336 | 100% | 33% |

- **Risk, visible already in calibration:** with 30 defects, 98% means missing none, so a single hard
  board sets the threshold. On `pcb3` that sends almost every good board to the VLM. We keep the rule
  and measure its price instead of adjusting it by hand.
- **Sensitivity analysis:** the main threshold is the lowest one, so higher ones send a subset of the same
  images to the VLM. The evals reuse those replies to report recall, false alarms, VLM calls and cost at
  the calibration thresholds for 95%, 90% and 80% recall and at anomalib's 0.5, with no new calls. This is
  valid because nothing sent to the VLM depends on the threshold. It is informative only: **the main
  result is the one at the 98% threshold**.
- **Region shown to the VLM:** pixels above 70% of the heatmap's own maximum. The previous absolute cut-off
  (0.5) left 184 of the 240 calibration boards without a region. With the relative one the box touches the
  real defect on 97-100% of the defective calibration boards of each line.

## 15. Which Claude model writes the reports

- **Rule, fixed before comparing:** Sonnet 5.6 unless Opus 5.6 is clearly better. Both run the `hybrid` mode
  on the same 40 calibration boards, all flagged by PatchCore: 5 good and 5 defective per line. A board
  counts as right if a good one is not called defective, or a defective one is, with a correct type. Opus
  must get **at least 4 more boards right (10 points) and miss no more defects than Sonnet**.
- **Why a margin:** Opus costs twice as much per token, and one or two boards out of 40 can change between
  identical runs (#16).
- **Results** (effort `low`, 40 boards per round, one run per model):

  | Round | Model | Boards right | Defects kept | Type match | False alarms filtered | Cost per call |
  |---|---|---|---|---|---|---|
  | 1, first prompt | Sonnet 5.6 | 30/40 | 17/20 | 13/17 | 17/20 | $0.0099 |
  | 1, first prompt | Opus 5.6 | 37/40 | 20/20 | 19/20 | 18/20 | $0.0181 |
  | 2, revised prompt | Sonnet 5.6 | 33/40 | 19/20 | 17/19 | 16/20 | $0.0099 |
  | 2, revised prompt | Opus 5.6 | 34/40 | 20/20 | 18/20 | 16/20 | $0.0186 |

  These costs are per board sent to the VLM; the cost per inspected board is lower, because boards below
  the threshold cost nothing.
- **Round 1: Opus met the rule**, 37 boards right against 30, with no missed defects against 3.
- **What we changed after it:** the prompt, **using Sonnet's errors**. Two of the three defects it missed were
  absent parts it took for "unpopulated by design", so we added a description of a good board per line,
  which an operator would also know. Opus had not made those mistakes, so the change could only help Sonnet
  catch up.
- **Round 2:** same rule, new prompt, another sample. It **partly overlaps the first one**: 17 of its 40
  boards had already been used in round 1, whose errors shaped the prompt. Opus got 34 right and Sonnet 33.
- **Decision: Sonnet 5.6** as the main configuration. With the prompt we deploy, Opus is short of the 4
  boards the rule asks for, at 1.9 times the cost.
- **How solid this is:** moderately. Repeating the comparison after adapting the prompt to one of the two
  models favours that model, and 40 boards cannot detect a small difference. **Opus missed no defects in
  either round** (40 of 40 kept, against 36 of 40 for Sonnet), and recall is what this client cares about
  most. That is why Opus runs as the secondary configuration in the evaluation (#19).

## 16. VLM replies are not repeatable

- **Limitation:** current Claude models reject `temperature`, so the same image can get a different reply.
- **Measured:** 24 calibration boards (3 good and 3 defective per line) sent twice with the same settings, in
  the three modes that use the VLM. **1 of 69 replies changed its verdict** (a good `pcb4` board in
  `vlm_fewshot`, from false alarm to OK) and none changed only the defect type. Severity changed in 4 of 69, and
  the wording of the description in all of them.
- **What it means:** the evaluation runs once, so its numbers carry this noise on top of sampling error. A
  difference of one or two boards between modes is not evidence. With 69 replies the true rate of changes
  could still be several percent.
- **Alternatives:** majority vote over several calls, which multiplies the cost by the number of calls.

## 17. Prompts frozen on calibration before the evaluation

- **Process:** three prompt versions, all judged on calibration images. Version 2 added the description of a
  good board per line. Version 3 corrected two type descriptions (pins cut off are `missing` in VisA, not
  `bent`) and said that lint, dust and handling marks are normal.
- **Same information for every VLM mode:** catalog, description of a good board and reply rules are shared.
  The modes differ only in the images and in what the prompt says about them.
- **Stopped there on purpose:** with 240 calibration images, more changes would fit those images.
  Calibration numbers are therefore optimistic and are not reported as results.
- **Cost of calibration:** $5.98 out of a $10 limit, including both model comparisons.

## 18. Load models pickled on Python 3.13

- **Problem:** Colab runs Python 3.13, which pickles `Path` objects under `pathlib._local`. That module does not
  exist in 3.12, used by our Docker image, CI and dev machine, so the published models failed to load.
- **Decision:** `PatchCoreDetector` registers `pathlib` under that name before loading, except on 3.13.
- **Alternatives:** move everything to 3.13, which leaves the models tied to one Python version; export them
  again, which changes files already published and measured.

## 19. Final evaluation: configurations declared before running it

- **Declared on 2026-12-24, before any image of the evaluation split was sent to a model:**
  - **Main:** Sonnet 5.6, effort `low`, in the four modes. These are the project's results.
  - **Secondary:** `hybrid` with Opus 5.6, effort `low`. Reported only as a comparison of cost against
    recall. **It is not used to choose anything after seeing the results.**
- **Shared by both:** the frozen prompt (hash `259b34f4cb4f`), the thresholds in #14, the 562 evaluation boards (282
  good, 280 defective) and the detector.
- **Run once,** with a total limit of $30. If it stops, it resumes from the saved replies. Results are
  reported as they come out, whether or not a mode meets the client's targets (recall of at least 98% with
  at most 5% false alarms).
- **Results** (run once and completed without interruptions or unusable replies; $12.44 for the main
  configuration and $6.64 for the secondary one):

  | Mode | Model | Recall (95% CI) | False alarms | Type match | Boards sent to the VLM | Cost per board | Recall if "uncertain" is reviewed |
  |---|---|---|---|---|---|---|---|
  | `patchcore_only` | – | 95.7% (93%–98%) | 34.4% | – | 0% | $0.0000 | 95.7% |
  | `vlm_only` | Sonnet 5.6 | 97.5% (95%–99%) | 4.3% | 93.0% | 100% | $0.0081 | 97.9% |
  | `vlm_fewshot` | Sonnet 5.6 | 99.6% (98%–100%) | 12.1% | 95.7% | 100% | $0.0078 | 99.6% |
  | `hybrid` | Sonnet 5.6 | 93.2% (90%–96%) | 1.1% | 94.6% | 65% | $0.0062 | 93.2% |
  | `hybrid` (secondary) | Opus 5.6 | 94.6% (91%–97%) | 2.5% | 95.1% | 65% | $0.0118 | 94.6% |

  Per board:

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

- **No mode meets the client's targets over the four boards.** `vlm_fewshot` reaches the recall (279 of 280) with 12.1% false alarms.
  `vlm_only` meets the false-alarm limit (4.3%) with 273 of 280 defects, when 98% needs 275; its interval
  (95%–99%) includes the target. `hybrid` misses 19 defects and is the weakest on recall. Per board, three
  combinations do pass (`vlm_fewshot` on `pcb1`, `vlm_only` and `hybrid` on `pcb3`), but with 70 defects each
  their intervals go well below 98%.
- **The central hypothesis of Phase 2, in two parts:**
  - *PatchCore alone cannot meet the targets:* **supported on three of the four boards.** Even with the
    best possible threshold, picked by looking at these same images, 98% recall costs 27% false alarms on
    `pcb1`, 61% on `pcb2` and 39% on `pcb3`. On `pcb4` it costs 2.8%, so there PatchCore alone could be enough
    with a better calibrated threshold.
  - *A high-recall threshold plus the VLM as filter solves it:* **not supported.** The filter works (34.4% to 1.1%
    false alarms), but recall drops to 93.2%.
- **Where the hybrid loses defects:** 12 below PatchCore's threshold (4 on `pcb1`, 8 on `pcb2`) and 7 rejected by the
  VLM. With 30 defects per board, a threshold with 100% recall in calibration gave 95.7% here. The risk noted
  in #14 was real, though not where we expected: on `pcb3` it cost VLM calls, on `pcb2` it cost defects.
- **Threshold sensitivity** (main configuration, no new calls). Higher thresholds only lower the hybrid's
  recall: it was already limited by it.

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

- **Cost against recall (secondary configuration):** Opus 5.6 keeps 265 defects against 261 for Sonnet, with 7
  false alarms against 3, at 1.9 times the cost ($0.0118 against $0.0062 per board). Four boards each way, out of
  about 280, is too little to separate them. As declared, this changes no decision.
- **"Uncertain" hardly matters:** Sonnet used it in at most 3 of 562 boards per mode, so sending those boards to a
  person recovers one defect in `vlm_only` and none in the other modes. The human step has to review
  *flagged* boards, not only uncertain ones.
- **Escapes, with the brief's assumption of 1% defective boards:** about 36 PPM with `vlm_fewshot`, 250 with
  `vlm_only` and 680 with `hybrid`. The interval for `vlm_fewshot` reaches about 200 PPM.
- **How to read these numbers:**
  - Half of these boards are defective, unlike on a real line. Recall and false alarms do not depend on that, but
    precision, VLM calls and cost do. Among good boards only, `hybrid` sends 34% to the VLM and costs
    $0.0036 per board, against $0.0081 for `vlm_only`.
  - `vlm_fewshot` is cheap because the references are cached, which needs a steady flow of boards. Without the
    cache it would cost about $0.0162 per board.
  - Latency was measured with PatchCore on a Mac GPU (0.1 s). On CPU it takes about 0.7 s (#12).
- **What we do not do:** pick a new threshold, prompt or combination with these results. Any improvement needs
  boards that have not been used here. Candidates: more calibration defects per line, or `vlm_fewshot` with a
  second check only on the boards it flags.
