import data from "@/demo/results.json";

export type Mode = "patchcore_only" | "vlm_only" | "vlm_fewshot" | "hybrid";
export type ResultRow = (typeof data.modes)[number];

export const results = data;
export const MODES: Mode[] = ["patchcore_only", "vlm_only", "vlm_fewshot", "hybrid"];
export const LINES = ["pcb1", "pcb2", "pcb3", "pcb4"];

function find<T extends { mode: string; category: string }>(
  rows: T[],
  mode: string,
  category: string,
): T {
  const row = rows.find((r) => r.mode === mode && r.category === category);
  if (!row) throw new Error(`No results for ${mode} on ${category}`);
  return row;
}

export const result = (mode: Mode, category = "all") => find<ResultRow>(data.modes, mode, category);
export const opusResult = (category = "all") =>
  find<ResultRow>(data.hybrid_opus, "hybrid", category);

export const caught = (row: ResultRow) => Math.round(row.recall * data.defective);

export const stoppedByMistake = (row: ResultRow) => Math.round(row.false_alarm_rate * data.good);

export const missed = (row: ResultRow) => data.defective - caught(row);

export const stoppedPer100 = (row: ResultRow) => Math.round(row.false_alarm_rate * 100);

/** Share of all boards an operator would look at if this share of them arrived defective. */
export const workload = (row: ResultRow, defectRate: number) =>
  row.review_rate_good * (1 - defectRate) + row.recall_with_review * defectRate;
