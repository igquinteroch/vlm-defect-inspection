"use client";

import { useEffect, useState } from "react";

import { makeHeatmap } from "./api/live";
import type { Inspection } from "./api/types";

type Made = { id: string; attempt: number; inspection?: Inspection };

/**
 * The verdict arrives before the heatmap. This asks for the heatmap and gives the inspection with it
 * once it is ready. The request stays open: without it the backend would get no CPU to work.
 */
export function useHeatmap(inspection: Inspection) {
  const { id, heatmap_status, source } = inspection;
  const [attempt, setAttempt] = useState(0);
  const [made, setMade] = useState<Made | null>(null);
  const needed = heatmap_status === "pending" && source !== "demo";

  useEffect(() => {
    if (!needed) return;
    let current = true;
    makeHeatmap(id).then(
      (done) => current && setMade({ id, attempt, inspection: done }),
      () => current && setMade({ id, attempt }),
    );
    return () => {
      current = false;
    };
  }, [id, needed, attempt]);

  const answer = made?.id === id && made.attempt === attempt ? made : null;
  // Only the heatmap is taken from the answer: the board may have a decision by now.
  const withHeatmap = answer?.inspection
    ? {
        ...inspection,
        heatmap_status: answer.inspection.heatmap_status,
        heatmap_url: answer.inspection.heatmap_url,
        anomaly_score: answer.inspection.anomaly_score,
        bbox: answer.inspection.bbox,
      }
    : inspection;
  return {
    inspection: withHeatmap,
    generating: needed && !answer,
    failed: needed && answer !== null && !answer.inspection,
    retry: () => setAttempt((n) => n + 1),
  };
}
