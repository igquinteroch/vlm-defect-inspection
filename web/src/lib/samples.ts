import data from "@/demo/samples.json";

import type { Inspection } from "./api/types";

/** Written by scripts/export_samples.py, in the order of the gallery. */
export type Sample = {
  name: string;
  thumb_url: string;
  /** The photo as VisA publishes it: the one the evaluation used, and the one sent to Claude. */
  original: string;
  product_line_id: string;
  true_types: string[];
  inspection: Inspection;
};

export const samples = data as unknown as Sample[];

export type Outcome = "correct" | "wrong_type" | "false_alarm" | "missed" | "undecided" | "none";

/** The system's report against the dataset's label, with the rules of the evaluation. */
export function outcomeOf(trueTypes: string[], i: Inspection): Outcome {
  if (!i.verdict) return "none";
  if (i.verdict === "uncertain") return "undecided";
  if (trueTypes.length === 0) return i.verdict === "ok" ? "correct" : "false_alarm";
  if (i.verdict === "ok") return "missed";
  return i.defect_type && trueTypes.includes(i.defect_type) ? "correct" : "wrong_type";
}
