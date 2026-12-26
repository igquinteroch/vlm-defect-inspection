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

## 20. The app defaults to `vlm_fewshot`; `hybrid` is an option per product line

- **Decision:** `vlm_fewshot` with Sonnet 5.6 is the default mode, and `hybrid` can be chosen per product line.
  Every `defect` and `uncertain` result goes to an operator. The review screen also shows **PatchCore's heatmap
  as a visual aid**. The VLM decides the verdict; the heatmap never changes it.
- **Why:** `vlm_fewshot` missed 1 of 280 defects and `hybrid` 19 (#19). For this client an escaped defect is much
  worse than a second look. `hybrid` suits lines where review capacity is the bottleneck.
- **False alarms are measured as workload.** With a person reviewing, a false alarm is not a scrapped board. We
  report the share of boards sent to review (`defect` or `uncertain`): 13.1% of good boards with `vlm_fewshot`,
  4.3% with `vlm_only` and 1.4% with `hybrid`. If 1% of boards arrive defective *(assumed)*, that is about 14%, 5%
  and 2% of all boards. In the evaluation set it is 56%, 51% and 47%, because half of its boards are defective.
- **Not a change of target:** the 5% false-alarm limit was set before the evaluation and `vlm_fewshot` still
  misses it. What changes is how we explain its cost to the client, who has to set the acceptable workload.
- **Why keep PatchCore in the default mode:** `vlm_fewshot` returns a location in words but no region. The heatmap
  shows the operator where to look.
- **Cost of the heatmap:** no VLM cost, but the backend still needs PatchCore: about 0.7 s of CPU per board and
  1.8 GB of RAM with the four models (#12). Computing it only for boards that go to review would avoid most
  of the CPU time.
- **Risk:** the heatmap can point at the wrong place or disagree with the VLM, and steer the operator. PatchCore
  scored 12 of the 280 defective boards below its threshold. The screen must label it as an aid and show the
  VLM's own description next to it.
- **Alternatives:** `vlm_only`, with less review work but 7 missed defects; flagging a board when either PatchCore or
  the VLM does, which would send at least the 34% of good boards PatchCore flags to review.

## 21. Postgres with SQLAlchemy and Alembic, tested on both SQLite and Postgres

- **Decision:** SQLAlchemy 2 models and Alembic migrations. Postgres runs locally with docker compose and on Neon
  in production. Tests use in-memory SQLite, and CI runs the same tests on Postgres as well.
- **Why both:** SQLite needs no setup, so anyone can run the tests. It also accepts things Postgres rejects, and
  drops time zones. A test also checks that the migrations build exactly the current models.
- **Traceability:** each inspection stores the mode, model and threshold it ran with. Changing a line does not
  rewrite its history.
- **The published results belong to the initial configuration.** A test compares the prompts built from the seeded
  lines with those of the evaluation (#17). An edited catalog, threshold or reference is no longer covered by them.
- **Images** stay outside the database, behind a protocol: a local folder in development, Google Cloud Storage in
  production. The GCS version has only run against a fake client until the deploy.

## 22. One endpoint per board, and no Gradio demo

- **Decision:** `POST /api/v1/inspections` replaces `/inspect`. The product line sets the mode, so the client no
  longer sends it. The Gradio demo is gone: `/docs` covers manual tests until the web app exists.
- **Why:** an operator should not choose the inspection strategy board by board, and a second UI would have to be
  maintained for a few weeks and then thrown away. The four modes are still available to the evals.
- **Trade-off:** `vlm_only` and `patchcore_only` cannot be tried from the API.

## 23. Batches without background work

- **Decision:** a batch is created empty. The client sends each photo to `POST /inspections` with the `batch_id`, and
  `GET /batches/{id}` reports the progress. Failed boards are retried one by one, with the stored photo.
- **Why:** Cloud Run only gives CPU to a container while it answers a request, unless you pay for always-on CPU.
  Work left for after the response could stall or be lost. With one short request per board, the service can
  scale to zero and stay in the free tier, with no queue or worker to run.
- **Trade-offs:** the batch advances only while the client is open, and the client controls the pace. If it closes,
  the batch waits with what it has. A plant that uploads thousands of boards would need a queue and a worker.
- **Resending is safe:** a board is identified by `board_ref` within its batch. A finished one is returned without
  paying the VLM again, and the same reference with a different photo is rejected.
- **Safe failure:** a board needs review from the moment it is received until the system passes it. If the server
  stops halfway, the board counts as failed after 10 minutes and enters the review queue.

## 24. Operators record what they see, not whether the system was right

- **Decision:** a review stores a verdict (`defect` or `ok`) and a defect type, instead of confirmed/rejected.
  Agreement with the VLM is computed in the metrics.
- **Why:** it works the same for `defect`, `uncertain` and failed boards, where there may be nothing to confirm. Each
  decision is also a label that can be reused to recalibrate thresholds or evaluate a new model.
- **One decision per board**, enforced by the database. Boards the system passed accept one too, for when
  somebody finds an escaped defect.
- **Reading the agreement rate:** almost only flagged boards are reviewed, so it says how often a flag is right. It
  is not the system's accuracy, and it says little about escapes.

## 25. Heatmap colors use an absolute scale

- **Decision:** full red starts at 0.5, anomalib's pixel threshold, or at the board's own maximum if that is higher.
  The heatmap is computed only for boards in review.
- **Why:** the first version scaled each map to its own maximum. On good boards that painted noise red over the whole
  photo, which would push the operator to see defects that are not there. On calibration images, the median peak
  is 0.16-0.29 on good boards and 0.32-0.56 on defective ones.
- **Trade-off:** a subtle defect shows up in yellow or not at all. An almost empty heatmap means that PatchCore found
  nothing, which is not proof that the board is good.
- The region sent to the VLM in `hybrid` still uses the relative rule from #14.

## 26. Demo data: real results, simulated history

- **Decision:** `scripts/import_demo.py` loads `vlm_fewshot` predictions from the evaluation: the 282 good boards and
  30 of the 280 defective ones, picked at random with seed 42. `--all` loads the 562.
- **Real:** photos, verdicts, reports, tokens, cost and latency, exactly as they came out, with all 37 good boards
  that were sent to review. The heatmaps come from the deployed models.
- **Simulated:** dates, batches and the operators' decisions, which copy VisA's labels. The last 7 days stay
  undecided. All of it is marked `source=demo` and the operator is called "Demo operator (simulated)".
- **What the sample does not show:** `vlm_fewshot` missed 1 of the 280 defects and the random 30 do not include it.
  The demo shows no escapes; the evaluation (#19) does. We did not add it by hand.
- **Not a real defect rate:** about 10% of these boards are defective, much more than on a real line, and the
  simulated operator is never wrong. Agreement on demo data is agreement with VisA's labels.

## 27. The web app starts in demo mode, from a static snapshot

- **Changed by #36:** there is no switch between demo and live any more. The snapshot stays, for the same reasons.
- **Decision:** the frontend ships with a frozen copy of the demo data and always starts there. If the backend
  does not answer `/health`, live inspection is off and the screen says so.
- **Why:** Cloud Run scales to zero, and loading torch and the models takes a while. A recruiter who opens the link
  should not wait for that, and the demo must survive an exhausted budget or a paused database.
- **How:** `scripts/export_demo_snapshot.py` reads the running API, only `source=demo`. The metrics are the backend's
  own answers, per line and in total, so no formula is written twice. The evaluation's numbers are exported from
  `results/`, never typed by hand. Screens read from one interface with two implementations, live and snapshot.
- **What the demo does not pretend:** stored results are labeled as stored. A visitor's review decisions stay in
  their browser and do not change the dashboard.
- **Demo boards hide their file name.** VisA's folders are called `good` and `bad`, which would give the reviewer
  the answer, so the screens show a short code. The CSV keeps the original name.
- **Trade-off:** the snapshot has to be exported again when the demo data or the API's responses change. The
  JSON files are not checked against the schema when the site is built.
- **Alternatives:** calling the API with a loading screen; a mock server. Both need something running.

## 28. Reduced VisA photos in the repository, as an exception

- **Decision:** `web/public/demo/` contains 87 VisA photos: the 67 boards that went to review, 12 that passed and 8
  reference photos, plus 67 heatmaps made by this project. 9.7 MB in total with the CSV files. The rule "never commit
  datasets" stays for everything else.
- **Why:** Vercel publishes what is in the repository, and the demo needs the photos without a backend.
- **License:** VisA is CC BY 4.0, which allows it with attribution. `web/public/demo/ATTRIBUTION.md` cites the paper
  and the dataset and lists the changes (960 px, WebP). The footer of every screen has the attribution too.
- **Limits:** only what the demo shows, about 2% of the 4,400 images of the four boards. The other 233 boards of the
  demo count in the metrics and the CSV, without a photo.
- **Extended in #37:** `web/public/samples/` adds the 12 sample boards, with the original JPEG of each (4.3 MB in total).
- **Alternative:** a separate bucket. It keeps the repository smaller but adds a service to pay for and maintain.

## 29. Confirmed defect rate

- **Decision:** `confirmed_defect_rate` is the boards an operator marked as `defect` ÷ all boards inspected, whatever
  the system had said. The dashboard shows it instead of `defect_rate`, which also counts flags nobody has
  reviewed.
- **Why:** with 12% false alarms, unreviewed flags inflate the rate. In the demo it is 9.3% against 11.9%.
- **Trade-off:** it lags. Boards still waiting count as not confirmed, so the latest weeks look lower than they will
  end up. The chart says so.
- **Not `confirmed_defects`:** that count needs the system and the operator to agree, so it would leave out a
  defect that the system passed and a person found.

## 30. Web stack: Next.js, a client generated from OpenAPI, and our own components

- **Decision:** Next.js with TypeScript, Tailwind CSS with our own tokens, Radix for switches, tabs, menus and radio
  groups, and charts written as SVG. Types come from `web/openapi.json` with `openapi-typescript`.
- **Why generated types:** a change in the API that breaks a screen fails the typecheck. CI checks that the document
  matches the backend and that the types match the document.
- **Why no component template or chart library:** six screens and two kinds of chart do not justify one, and an
  inspection tool should not look like a generic admin panel. Every chart has a table with the same values.
- **Batches are sent one board at a time**, as #23 describes. It also lets the first board write the prompt cache that
  the next ones read. It is slower than sending several at once.
- **Tests:** Playwright runs every screen on desktop and phone sizes with no backend, with an accessibility check
  (axe) and a check that nothing overflows. Live mode is tested against responses written in the test.

## 31. How often a flag is right is its own metric

- **Decision:** `flags_confirmed_rate` is the boards the system flagged as `defect` and an operator confirmed ÷ all the
  flags an operator has decided (`flags_reviewed`). The dashboard reads it from the API.
- **Why not `agreement_rate`:** that one also counts reviewed boards that the system had passed, so it answers another
  question. In the demo both are 51.8% because no passed board was reviewed; in real use they would differ.
- **Why in the backend:** the web app was dividing two counts by itself for a while. Metrics have one definition, in one
  place.

## 32. Cloud Run in us-central1, with the models inside the image

- **Region:** `us-central1` for Cloud Run, Cloud Storage and Artifact Registry. The free storage exists only in
  `us-central1`, `us-east1` and `us-west1`, and Cloud Run has its lowest price in all three. The database is a
  Neon project in AWS `us-east-2` (Ohio), which cannot move, and Iowa is close to it. Having the three services in one
  region also makes the traffic between them free.
- **Trade-off:** API and database are in different clouds and states, so every query crosses the internet. A request
  makes few queries and an inspection waits seconds for Claude, so we expect it not to be noticeable. Not measured yet.
- **Size: 4 GiB and 2 vCPU.** The four models peaked at 1.76 GB on Linux (#12) and 1.5 GB on a Mac's CPU. Uploaded
  photos need memory on top, so 2 GiB is too tight. With this size, the free CPU and the free memory run out together,
  after 25 hours of active instance a month.
- **Models inside the image,** at a fixed commit of the Hugging Face repository. Google documents that the size of the
  image does not affect the start, because it is streamed. Downloading them would add 597 MB to every cold start, keep a
  second copy in memory (the disk of a container is memory) and make the start depend on another service. The
  commit also matters for safety: the files are pickles, which run code when they load.
- **PatchCore loads after the start.** The API answers as soon as Python has imported it, without torch (89 MB on a
  Mac). The model loads in a thread while Claude answers the first inspection, because only flagged boards need it. A
  hybrid line needs it first and waits.
- **Alternatives:** loading everything before answering makes every visitor wait, including those who only read; one
  permanent instance costs about $39 a month even when idle; a GPU is not needed at 0.7 s per image on CPU.
- **Measured on Cloud Run (2026-12-24, few samples):** a new instance starts in 4.0 to 7.0 s and uses about 100 MB. With one
  model loaded it uses 27% of the 4 GiB, about 1.1 GiB; all four together have not been measured there.
- **The first inspection of a new instance took 89 s** (one sample); the next one, 5.2 s. About 78 s passed before
  anomalib was imported and 11 s went to loading the model and the prediction. The likely cause is the streaming: the
  image does not slow the start, but torch's files are fetched when they are first read. On a Mac the import takes
  2.7 s. Entry 35 is the answer to this.

## 33. A public demo that cannot be used to spend money or publish images

- **Decision:** with `INSPECTOR_PUBLIC_DEMO`, anybody can read the demo boards and inspect 5 boards a day, with 20 a day
  for all visitors together. Changing a line, recording a decision and reading what others sent need an
  administration token. Without the setting the API is open, as before, for local use.
- **Why visitors' boards are not listed:** the history was going to be public. Then anybody could have put an
  offensive or private photo on a site with my name on it. A visitor's result can be read only with its id, a random
  UUID, so whoever has the link can open it. The upload screen says so.
- **Deleted after 7 days:** photos by a rule of the bucket, whether or not anybody visits; the results when the next visitor sends
  a board. The bucket's soft delete is off, because it would keep the photos for 7 more days.
- **Limits live in the database,** because the instance stops when nobody uses it and would forget them. One SQL statement
  checks and counts, so two requests at once cannot both take the last place, and it is committed together with the
  inspection. Retries count, since they pay again.
- **Addresses are not stored:** the key is an HMAC of the address and the day. An IPv6 `/64` counts as one address.
  Only the last entry of `X-Forwarded-For` is used, because the caller can write the others.
- **What it costs at most:** 20 boards a day at the $0.0078 average of the evaluation are $4.70 a month; at the price of its
  most expensive board, $11.70. The spend limit in the Claude Console, $10 a month, is the one that cannot be exceeded.
- **The administrator has no limit,** to be able to show the product after visitors have used up the day.
- **Visitors get a plain message when an inspection fails.** The first one in production showed Anthropic's error, which
  talks about the account's spend limit. The full error is in the log.
- **Limitations:** people behind one office network share 5 boards, while one with IPv4 and IPv6 can get 5 with each; somebody with many addresses can use up the 20 and
  leave the others in demo mode; one shared token says nothing about who used it. Real accounts are out of scope for v1.

## 34. Deploys from GitHub Actions, without keys

- **Decision:** a push to `main` that passes every check builds the image, applies the migrations and deploys. GitHub
  identifies itself with Workload Identity Federation, limited to `main` in this repository.
- **Migrations run in a Cloud Run job,** so the database's address stays in Secret Manager and never reaches GitHub. They run
  before the new version, so each one must also work with the previous code.
- **Through a service account,** although Google prefers the direct way: a direct token lasts 10 minutes, less than a
  first build with torch may take.
- **The last 3 images are kept,** enough to roll back. The layers with the dependencies and models are shared
  between them, so each deploy adds little.
- **The workflow is reusable:** everything specific to this project is an input.
- **Trade-off:** the check after the deploy (`deploy/smoke.sh`) finds problems when the new version already has traffic.
  Rolling back is one command in `docs/deploy.md`.
- **Alternatives:** Cloud Build adds another place to configure; a JSON key is a permanent password that can leak.

## 35. The models load before the first photo arrives

- **Problem:** the first inspection of a sleeping service took 89 s, almost all of it importing torch and anomalib (#32).
- **Decision, in two parts:** a thread starts loading Claude's client, torch, anomalib and the four models when the
  container starts, without delaying the API. And the web app sends `POST /warmup` once per session, when the visitor
  chooses a sample or opens the upload (until #36, when they changed to live mode). That request stays open until the models are ready, and the screen says so.
- **Why the thread is not enough:** with request-based billing, Cloud Run gives almost no CPU to an instance without open
  requests. The open request is what keeps the thread working.
- **What it does not do:** it never calls Claude and does not count towards the daily limit. An inspection sent before the
  end waits for its model.
- **Cost:** no more than the time the load takes, from the 25 free hours a month, each time the service wakes up.
- **Alternatives:** one permanent instance costs about $39 a month; CPU always assigned bills the idle minutes too;
  answering before the heatmap is ready needs a second request per board (done later, in #38).
- **Later:** exporting PatchCore to OpenVINO would remove torch from production. It has to give the same
  scores before replacing it, because the thresholds belong to these models (#14).
- **Measured on Cloud Run (2026-12-25),** three new instances each way, without calling Claude
  (`deploy/measure_cold_start.sh`). Seconds the request waited until PatchCore was ready, once the API answered:

  | Instance | Thread at start | No thread |
  |---|---|---|
  | 1 | 96.1 | 96.9 |
  | 2 | 87.2 | 87.5 |
  | 3 | 85.2 | 85.0 |

- **The thread alone gains nothing.** In runs 2 and 3 it had 8 to 9 s of advantage before the request, and the wait was the
  same: without an open request it does not advance. It stays because it costs nothing and helps where the CPU is
  always available.
- **What helps is the signal from the web app.** The load is not shorter: it happens while the visitor looks at the
  samples. Somebody who takes 40 s waits 40 s less.
- **Measured again with the verdict first (#38),** the same day: three new instances with one real inspection each
  (`deploy/measure_first_inspection.sh`). It is the worst case, somebody who presses the button at once, so the
  inspection and `/warmup` are sent together. Seconds since the inspection was sent, with the API already up:

  | Instance | Verdict | Heatmap | Claude's own time |
  |---|---|---|---|
  | 1 | 29.3 | 85.3 | 2.4 |
  | 2 | 32.0 | 91.9 | 2.9 |
  | 3 | 27.2 | 81.1 | 2.6 |

- **The first verdict went from 89 s to between 27 and 32 s.** With the start (5.5 to 7.1 s), a visitor waits up to about
  40 s for the verdict and 100 s for the heatmap. The 89 s are from a single inspection.
- **Claude is not what is slow:** it answers in less than 3 s. The rest is most likely the inspection competing with the
  import of torch for the same two CPUs, which was not measured separately. Delaying PatchCore until the first
  verdict might shorten it further, at the price of a later heatmap.
- **Limits of the measurement:** six instances on one day. Both ways load the four models, while before this change the
  first inspection loaded only its own. In runs 2 and 3 Cloud Run started the instance just before the first request.

## 36. The web app starts with a result, not with an explanation

- **Problem:** the first version opened with an overview, a menu of six screens and a Demo/Live switch. A visitor had to
  understand the project before trying it.
- **Decision:** the home page is the product. One sentence, a gallery of 12 boards, and the first one already open with
  its photo, heatmap, verdict and explanation. Choosing another changes the result on the same page. The goal is that
  somebody new understands it and tries it in less than 30 seconds. It has not been tested with users.
- **No global mode.** A sample shows its stored result at once and for free. "Run it live", or an uploaded
  photo, is a real inspection, and says how many are left. Under a live result, the stored one is a single line that says
  whether they agree and opens to show it.
- **Above the gallery:** the main result (279 of 280 defects), linked to the evaluation, and three short steps. Each result
  says where the board would go on a real line, with a link to Operations.
- **On a phone the verdict comes before the photo,** which would otherwise push it off the screen.
- **Three places:** Try it, Operations (review queue and dashboard) and How it was evaluated. Settings and batch upload
  need the administration token, so they are not in the menu: the footer has an "Admin" link. Operations shows the
  live database only with the token. The old addresses redirect.
- **One main number per block.** Cost, tokens, score and confidence are in "Technical details", and the evaluation shows
  its answer before the tables (#40). Nothing was removed: it is one click away. The configuration
  of each line, which visitors used to read in Settings, is now in the evaluation page.
- **Trade-off:** a visitor cannot send several photos at once any more. With five inspections a day it was of little use.

## 37. Which boards are in the gallery

- **Decision:** 12 boards from the evaluation, chosen by rules in `scripts/export_samples.py` and not by hand:
  - **8 defective boards,** one per defect type. The line is assigned by hand so that all four appear. Among its boards with
    that type and the fewest labels, the one with the median defect area in VisA's mask: neither the easiest nor
    the hardest. The rule does not look at the verdict.
  - **2 good boards that passed,** from `pcb1` and `pcb2`, with the median confidence of their line.
  - **1 false alarm,** from `pcb3`, also with the median confidence.
  - **1 missed defect,** the only one of `vlm_fewshot` in the evaluation.
- **Result:** 9 correct, 1 right to flag but with the wrong type, 1 false alarm and 1 miss. 3, 3, 2 and 4 boards per line.
- **`damage` is missing,** so 8 of the 9 types appear. Its median board has the same error as the `burnt` one (reported as
  `extra`), and it was replaced by a good board to have one example of each error. That is a choice about the result,
  and the only one besides the places reserved for a pass, a false alarm and a miss.
- **The selection has more errors than reality:** 3 of 12. The page says it, with a link to the full numbers.
- **Order:** the first four boards are clear hits, one per line: of the boards that were flagged with the right type and have
  a single label, the one with the highest confidence. The first is `bent`, easy to see for a non-expert. The other eight,
  with the three mistakes among them, are shuffled with a fixed seed. A visitor should see what the system does before seeing
  how it fails.
- **The answer is not given away:** each card shows only its line and number, and neither the names nor the file names say
  which ones are defective.
- **Why the original JPEGs are in the repository:** a live run must send the same photo the evaluation used. The
  reduced copies would be a different input.
- **A live run can differ from the stored one.** The model is not repeatable (#16), so the page says whether they agree.

## 38. The verdict does not wait for the heatmap

- **Problem:** in `vlm_fewshot` PatchCore only draws a visual aid, but the API answered after drawing it. After a cold
  start, Claude's answer waited for torch and the model to load.
- **Decision:** `POST /inspections` answers when Claude does, with `heatmap_status: "pending"`. The web app then sends
  `POST /inspections/{id}/heatmap`, shows "Generating heatmap…" and puts it over the photo when it arrives.
- **Why a second request and not a background task:** Cloud Run gives almost no CPU to an instance without open requests
  (#35). The request that waits for the heatmap is what lets it be made.
- **It is safe to leave open to visitors:** it calls no paid model, runs once per board, is made one at a time and does
  not count towards the daily limit. If it fails, the verdict is already stored and the heatmap can be asked for again.
- **`hybrid` still waits,** because there PatchCore decides whether Claude is called. The web app says so while it waits.
- **Result:** after a cold start the verdict takes 27 to 32 s instead of 89 s (#35).
- **Trade-off:** a client that only calls `POST /inspections` gets no heatmap for the review queue. The review screen asks
  for it when an operator opens the board.

## 39. The site speaks English and Spanish, and the stored reports are translated

- **Decision:** the whole interface is in both languages, English by default. The model
  always writes its reports (description and location) in English. The stored ones have a Spanish translation. The live
  ones stay in English, with a short note that says why.
- **Why the model does not write in Spanish:** the published results belong to the prompts that were evaluated (#17, #19).
  Asking for another language changes the prompt, and its recall and false alarms would be unknown until a new
  evaluation. The evaluation split was meant to run once.
- **How the stored reports are translated:** once and offline, with `scripts/translate_reports.py`. Claude Opus 5.6 got only
  the 161 texts of the 12 samples and the demo boards, not the photos. It cost $0.31. All pairs were read against the
  original afterwards: a repeated phrase and two awkward wordings were corrected, and no change of meaning was found.
- **Instructions are in the infinitive** ("Rechazar o retrabajar"), because the interface says "tú" and the first version
  of the translations said "usted". They were converted with a fixed list of verbs, without calling the model again, and
  read once more. The script now asks for the infinitive.
- **The original is never replaced.** The translation is a second field, `report_es`, next to it. Every metric and the
  CSV come from the original, and a test checks that no report is missing its translation.
- **The visitor knows it is a translation:** a note says so, with a button that shows the original.
- **Why live reports are not translated:** a second model call would add cost, delay and a text that nobody has read.
  An operator would decide on a translation that may say something else.
- **Limit:** the translations are in the web app's stored data and not in the API. With the administration token,
  Operations reads the database, and there the same demo boards appear in English.
- **What is translated:** defect types, severity and verdicts, because they are fixed values. The catalog descriptions
  have a Spanish version for reading only: the model still receives the English ones. The known error messages of the API
  are translated in the web app; one that is not in the list appears in English. The CSV does not change.
- **How:** both texts are written together in the code, `t("English", "Spanish")`. TypeScript does not compile if one is
  missing, and no library is needed. The trade-off is that every visitor downloads both, and that a third language would
  need another approach.
- **One address for both languages.** The choice is kept in the browser. The pages are built in English, so a visitor who
  chose Spanish sees nothing until the text is translated, instead of a flash of English. Search engines only see English.
- **Dark theme:** it follows the system until the visitor changes it. Choosing again what the system uses goes back to
  following it. Each colour is a light and dark pair in `globals.css`; the chart colours were validated on both
  backgrounds. Photos and heatmaps are never altered. The tests check contrast in both themes.
- **Before a real rollout in the plant:** operators in Guadalajara would need the reports in Spanish. That means a Spanish
  prompt, tuned on the calibration split and evaluated with new photos.

## 40. Anyone can understand the page, without technical knowledge

- **Problem:** the visitors include recruiters and plant managers. The page said VLM, recall, threshold and heatmap without
  explaining them.
- **Decision:** plain words first, and the technical term next to them only where it is useful. "Defects caught (recall)",
  "good boards stopped by mistake (false alarms)", and counts such as 279 of 280 beside each percentage. The calibration
  and evaluation splits are explained as practice and exam photos.
- **Help next to the term:** an ⓘ with a short text, for each term and each approach (`web/src/lib/glossary.ts`). One list, so a term means
  the same on every screen.
- **Why not a normal tooltip:** it does not open on a touch screen. This one opens with the mouse, a tap or the keyboard,
  closes with Escape, and gives its text to screen readers without being opened. It is never inside a link or a heading
  that opens something, where a tap would do two things.
- **The evaluation page answers first, on one screen.** One sentence with the result, the four approaches with everyday
  names and two counts each (defects missed out of 280, good boards stopped out of every 100), three sentences (why this
  one, what did not work, what it means for the client) and one line about how it was tested. It first started with a
  scatter plot, which needs two ideas at once: recall and false alarms. A second version had two bar charts and four
  sections of text; the charts repeated the cards, so they were removed. The scatter plot, the tables, the client's goals,
  the estimate, the Opus run, the method and the links are in one fold, "For technical readers". No figure changed.
- **The queue shows the problem, not the category.** The title of each board is what the model described. "Other" or "Not
  sure" said nothing to an operator; the type and the verdict are now small labels. The title
  takes two lines at most, and the whole text is on the page of the board.
- **The internal names stay** (`vlm_fewshot`, `hybrid`), in small print in the evaluation table, because the code and this
  document use them.
- **Trade-off:** "exam" is less exact than "evaluation split", and the page is longer. The exact terms are in
  this document. The wording has not been tested with real users.

## 41. Mint for accents, amber only for "uncertain"

- **Problem:** the logo, the line under the active tab and the chosen language were gold, close to the amber of "uncertain".
  The same colour was decoration in one place and a state in another.
- **Decision:** accents use a light mint, `#8fe3cf` (`--color-mint`), in both themes: logo, browser icon, active tab,
  chosen language, keyboard focus in the header, and a bar beside the demo data notice. Its contrast on the green of the
  header is 8.4:1; the gold had 6.7:1. On the light page it is only 1.3:1, so there it is decoration and never the only
  sign of something.
- **States keep their meaning:** red for defect, green for OK, amber for uncertain. The amber is more muted, and its
  background is stronger, because the old one was hard to tell apart with colour blindness:

  | Theme | Text / background | Contrast in the label | Lowest contrast on the page |
  |---|---|---|---|
  | Light | `#5e3a02` / `#f1dfb8` | 7.7:1 | 8.9:1 |
  | Dark | `#f0dba0` / `#463a1a` | 8.2:1 | 10.6:1 |

- **Colour blindness:** simulated for protanopia, deuteranopia and tritanopia (Machado 2009), as the distance in OKLab
  (x100) to green and red. The smallest distance between backgrounds went from 1.2 to 4.1 in light and from 2.0 to 5.7 in
  dark; between texts, from 2.9 to 4.0 and from 4.7 to 6.9. That is still not enough by itself, and red and green are also
  close for some people, so the icon and the word always go with the colour.
- **Not changed:** the yellow in the heatmap, which is part of its scale (#25), and the orange-yellow of PCB4 in the
  dashboard, which tells one board model from another.
