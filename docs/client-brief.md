# Client brief: PCB visual inspection

> **Fictional client.** This brief describes an invented company for a portfolio project. Figures
> marked *(assumed)* are placeholders that a real discovery would replace with plant data.

## Context

The client is a Tier 1 supplier that builds electronic control boards for automotive and medical
device customers at a plant in Guadalajara, Mexico. The first scope is four product lines, `pcb1` to
`pcb4`, represented here by the public VisA dataset.

Customers measure quality in PPM (defective parts per million shipped). An escaped defect can lead to
a recall or a safety risk, so the plant works under a zero-defect culture.

## Problem

Every board is inspected by eye. That is slow, varies by operator and shift, and leaves little
structured data about what fails and where. The client wants to **cut inspection time without letting
more defects escape**.

An earlier idea, "send every photo to an AI model", raised two concerns: whether it misses subtle
defects, and what it costs per board. This project answers both with evidence, by comparing four
strategies on the same images.

## Users

| User | Needs | Today |
|---|---|---|
| Inspection operator | A clear verdict, where to look, and a fast way to confirm or reject it | Inspects every board by eye |
| Quality engineer | Defect types and trends by line, traceable decisions, control over thresholds | Builds reports by hand from paper or spreadsheets |
| Plant manager | Inspection time, escapes and cost per board, at a glance | Learns about problems late |

## Functional requirements

1. Inspect one board image or a batch and return `ok`, `defect` or `uncertain`.
2. For a defect, report type, location and severity, and highlight the region on the image.
3. Send every `defect` and `uncertain` result to a person, who confirms or rejects it.
4. Keep a searchable history of inspections and human decisions.
5. Show defect rate by line and type, trends and cost, with CSV export.
6. Let each product line have its own model, thresholds and reference images.

## Non-functional requirements

- **Safe failure:** if the system cannot decide or a component fails, the board goes to a person. It
  is never passed silently.
- **Traceability:** each result records the strategy, score, latency and cost behind it.
- **Speed:** a result within a few seconds per board, so it does not hold up the station.
- **Easy onboarding:** new lines start from good boards only, since labeled defects are scarce.
- **Portability:** runs on a CPU server; no GPU at the plant.

## Success metrics

Targets are proposals to agree with the client before a pilot.

| Metric | Definition | Proposed target |
|---|---|---|
| Recall | Defective boards flagged ÷ all defective boards | ≥ 98%, and no worse than manual inspection |
| Escapes (PPM) | Incoming defect rate × (1 − recall) × 1,000,000 | No higher than today's baseline |
| Review workload | Boards sent to an operator (`defect` or `uncertain`) ÷ all boards inspected | To agree with the plant from operator capacity |
| False-alarm rate | Good boards flagged ÷ all good boards. Drives the review workload | ≤ 5% as a first proposal *(assumed)* |
| Inspection time | Operator seconds per board, including reviews | −50% vs. manual *(baseline to be measured)* |
| Cost per board | AI model cost ÷ boards inspected | ≤ USD 0.01 on average |

**What a false alarm costs.** A flagged board is not scrapped: an operator looks at it and confirms or rejects
the result. A false alarm is therefore workload, while a missed defect can reach the customer. The two errors
are not equal, and the right limit for the first one depends on how many boards operators can review per
shift. Today they look at 100% of them.

In the evaluation, and assuming 1% of boards arrive defective *(assumed)*:

| Mode | Recall | Good boards sent to review | All boards sent to review |
|---|---|---|---|
| `vlm_fewshot` (default) | 99.6% | 13.1% | about 14% |
| `vlm_only` | 97.5% | 4.3% | about 5% |
| `hybrid` (option per line) | 93.2% | 1.4% | about 2% |

The 5% limit was set before the evaluation and `vlm_fewshot` does not meet it. We keep that result as it is; the
question for the client is whether reviewing about 14% of boards is acceptable in exchange for fewer escapes.
A pilot must also measure how long a review takes and how often operators wrongly reject a real defect.

**How far the evidence goes.** Escapes depend on the plant's defect rate, which a dataset cannot
provide. If 1% of boards arrive defective *(assumed)*, 98% recall means about 200 PPM escaping this
step. The evaluation set has 70 defective boards per line. Even with zero misses, the 95% upper bound
on the miss rate would be about 4%, or roughly 430 PPM at that defect rate. These results can choose a
strategy and justify a pilot. They cannot prove a PPM target; that needs a pilot on real production.

## Constraints

- A person stays in the loop. The system prioritizes and explains; it does not release boards alone.
- Few labeled defects per line, and new defect types can appear at any time.
- Images are sent to an external AI provider. A real client would need to approve this.
- Demo hosting runs on free tiers, with a small capped budget for AI calls.
- VisA images are clean and well lit; factory lighting and camera position will differ.

## Out of scope for v1

- Live camera streams, line control or automatic rejection.
- Integration with the plant's manufacturing (MES) or ERP systems.
- User accounts, roles and multiple plants.
- Electrical or functional testing, and defects not visible in a photo.
- Regulatory validation for automotive or medical use.
