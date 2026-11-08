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
