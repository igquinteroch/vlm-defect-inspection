import type { DataSource, Inspection, InspectionPage, Metrics, ProductLine } from "./types";

/**
 * The static snapshot written by scripts/export_demo_snapshot.py. Decisions made by a visitor stay
 * in this browser and never touch the snapshot's metrics.
 */

const STORAGE_KEY = "vlm-inspection-demo-reviews";

type Decision = NonNullable<Inspection["review"]>;

// JSON files are imported on demand, so they are not part of the first load.
const loadInspections = async () =>
  (await import("@/demo/inspections.json")).default as unknown as Inspection[];
const loadLines = async () =>
  (await import("@/demo/product-lines.json")).default as unknown as ProductLine[];
const loadMetrics = async () =>
  (await import("@/demo/metrics.json")).default as unknown as Record<string, Metrics>;

function readDecisions(): Record<string, Decision> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
  } catch {
    return {}; // storage blocked or edited by hand
  }
}

function withDecision(i: Inspection, decision: Decision | undefined): Inspection {
  if (!decision) return i;
  return {
    ...i,
    review: decision,
    review_status: "reviewed",
    final_verdict: decision.verdict,
    final_defect_type: decision.defect_type,
  };
}

/** The snapshot, newest first, with the visitor's decisions on top. */
async function boards(line: string | null): Promise<Inspection[]> {
  const decisions = readDecisions();
  const all = await loadInspections();
  return all
    .filter((i) => !line || i.product_line_id === line)
    .map((i) => withDecision(i, decisions[i.id]));
}

const page = (items: Inspection[]): InspectionPage => ({
  items,
  total: items.length,
  limit: items.length,
  offset: 0,
});

export const demoSource: DataSource = {
  lines: loadLines,
  async metrics(line) {
    const metrics = (await loadMetrics())[line ?? "all"];
    if (!metrics) throw new Error("This product line is not in the demo data.");
    return metrics;
  },
  async csv(line) {
    const response = await fetch(`/demo/exports/${line ?? "all"}.csv`);
    if (!response.ok) throw new Error("The file could not be downloaded.");
    return response.blob();
  },
  async pending(line) {
    return page((await boards(line)).filter((i) => i.review_status === "pending").reverse());
  },
  async reviewed(line) {
    return page((await boards(line)).filter((i) => i.review_status === "reviewed"));
  },
  async inspection(id) {
    const found = (await boards(null)).find((i) => i.id === id);
    if (!found) throw new Error("This board is not in the demo data.");
    return found;
  },
  async review(id, decision) {
    const current = await demoSource.inspection(id);
    if (current.review) throw new Error("This board already has a decision.");
    const saved: Decision = {
      verdict: decision.verdict,
      defect_type: decision.defect_type ?? null,
      operator: decision.operator,
      comment: decision.comment || null,
      created_at: new Date().toISOString(),
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readDecisions(), [id]: saved }));
    } catch {
      throw new Error("Your browser does not allow this site to store the decision.");
    }
    return withDecision(current, saved);
  },
};

export const hasVisitorDecisions = () => Object.keys(readDecisions()).length > 0;

export const clearVisitorDecisions = () => localStorage.removeItem(STORAGE_KEY);

/** Boards for the Inspect screen: some the system passed, some it flagged, false alarms included. */
export async function sampleBoards(line: string): Promise<Inspection[]> {
  const all = (await loadInspections()).filter((i) => i.product_line_id === line);
  const defects = all.filter((i) => i.verdict === "defect" && i.review?.verdict === "defect");
  const falseAlarms = all.filter((i) => i.verdict === "defect" && i.review?.verdict === "ok");
  const passed = all.filter((i) => i.review_status === "not_required");
  return [
    defects[0],
    passed[0],
    defects[1],
    falseAlarms[0],
    passed[1],
    defects[2],
    passed[2],
  ].filter((i) => i !== undefined);
}
