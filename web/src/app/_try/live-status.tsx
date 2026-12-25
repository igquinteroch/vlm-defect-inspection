"use client";

import { LoaderCircle } from "lucide-react";

import { Notice } from "@/components/ui";
import { useDataMode } from "@/lib/data-mode";
import type { Run } from "@/lib/use-live-runs";

/** How many real inspections are left, or why there are none. */
export function LiveCounter() {
  const { backend, access, checkAgain } = useDataMode();
  const left = access?.remaining_today;
  if (backend === "offline") {
    return (
      <p role="status" className="text-sm text-ink-2">
        Live inspection is off right now.{" "}
        <button type="button" onClick={checkAgain} className="underline underline-offset-2">
          Check again
        </button>
      </p>
    );
  }
  return (
    <p role="status" className="text-sm text-ink-2">
      {backend !== "online"
        ? "Starting the live backend…"
        : left === 0
          ? "No live inspections left today. Come back tomorrow."
          : left == null
            ? "A new inspection takes a few seconds."
            : `${left} live ${left === 1 ? "inspection" : "inspections"} left today.`}
    </p>
  );
}

/** What is happening while a real inspection has no verdict yet. */
export function RunProgress({ run }: { run: Run }) {
  if (run.state === "error") {
    return <Notice tone="error" title={run.error ?? "The inspection could not be sent."} />;
  }
  if (run.state === "done") return null;
  return (
    <div role="status" className="flex gap-3 rounded-md border bg-sheet px-4 py-3.5">
      <LoaderCircle
        className="mt-0.5 size-5 shrink-0 animate-spin text-action"
        aria-hidden="true"
      />
      <div>
        <p className="font-medium">
          {run.state === "waking"
            ? "Starting the live backend…"
            : run.hybrid
              ? "PatchCore checks the board first…"
              : "Claude is looking at the board…"}
        </p>
        <p className="text-sm text-ink-2">
          {run.state === "waking"
            ? "It sleeps when nobody uses it. This can take a minute."
            : run.hybrid
              ? "This line needs PatchCore before Claude. If the backend was asleep, that can take two minutes."
              : "The verdict comes first and the heatmap follows."}
        </p>
      </div>
    </div>
  );
}
