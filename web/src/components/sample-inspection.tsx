import inspections from "@/demo/inspections.json";
import type { Inspection } from "@/lib/api/types";

import { BoardImage } from "./board-image";
import { VerdictBadge } from "./verdict";

const SAMPLE = "28affd4d"; // a bent header pin: easy to see for someone who is not an expert

/** One real result on the first screen, so visitors see the product before reading about it. */
export function SampleInspection() {
  const boards = inspections as unknown as Inspection[];
  const board =
    boards.find((i) => i.id.startsWith(SAMPLE)) ?? boards.find((i) => i.verdict === "defect");
  if (!board) return null;
  return (
    <section aria-label="Example of a real result">
      <BoardImage inspection={board} />
      <div className="-mt-px rounded-b-md border bg-sheet px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Bent header pin on PCB1</h2>
          <VerdictBadge verdict={board.verdict} />
        </div>
        <p className="mt-1.5">{board.description}</p>
        <p className="mt-1.5 text-sm text-ink-2">
          Written by Claude Sonnet 5.6 during the evaluation.
        </p>
      </div>
    </section>
  );
}
