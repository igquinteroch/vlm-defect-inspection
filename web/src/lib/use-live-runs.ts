"use client";

import { useState } from "react";

import { inspectBoard, liveSource } from "./api/live";
import type { Inspection } from "./api/types";
import { useDataMode } from "./data-mode";

export type Run = {
  state: "waking" | "running" | "done" | "error";
  /** The line runs PatchCore before Claude, so the verdict has to wait for it. */
  hybrid?: boolean;
  inspection?: Inspection;
  error?: string;
};

/** Real inspections, one at a time. Each result is kept: going back to a board does not pay again. */
export function useLiveRuns() {
  const { whenOnline, prepare, refreshAccess } = useDataMode();
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const set = (key: string, run: Run) => setRuns((all) => ({ ...all, [key]: run }));

  async function start(key: string, line: string, photo: () => Promise<File>) {
    set(key, { state: "waking" });
    try {
      if (!(await whenOnline())) {
        throw new Error("The live backend is not responding. The stored results still work.");
      }
      prepare();
      set(key, { state: "running" });
      void liveSource.lines().then(
        (lines) => {
          const hybrid = lines.find((l) => l.id === line)?.mode === "hybrid";
          setRuns((all) =>
            all[key]?.state === "running" ? { ...all, [key]: { ...all[key], hybrid } } : all,
          );
        },
        () => undefined, // only a hint for the waiting text
      );
      set(key, { state: "done", inspection: await inspectBoard(await photo(), line) });
    } catch (reason) {
      set(key, { state: "error", error: (reason as Error).message });
    }
    refreshAccess();
  }

  return {
    runs,
    start,
    busy: Object.values(runs).some((r) => r.state === "waking" || r.state === "running"),
    clear: (key: string) =>
      setRuns((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key))),
  };
}
