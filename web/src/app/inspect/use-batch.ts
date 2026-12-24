"use client";

import { useEffect, useRef, useState } from "react";

import { ApiError, createBatch, inspectBoard, retryInspection } from "@/lib/api/live";
import type { Inspection } from "@/lib/api/types";

export const MAX_BOARDS = 50;
const MAX_BYTES = 10 * 1024 * 1024;

export type Item = {
  /** Unique in the batch: it is also the board_ref sent to the API. */
  ref: string;
  file: File;
  state: "queued" | "running" | "done" | "error";
  inspection?: Inspection;
  error?: string;
};

export function problemWith(file: File): string | null {
  if (!["image/jpeg", "image/png"].includes(file.type)) return "not a JPEG or PNG photo";
  if (file.size > MAX_BYTES) return "larger than 10 MB";
  return null;
}

/** File names, with a number added when two photos have the same one. */
export function toItems(files: File[]): Item[] {
  const used = new Set<string>();
  return files.map((file) => {
    let ref = file.name;
    for (let n = 2; used.has(ref); n++) ref = `${file.name} (${n})`;
    used.add(ref);
    return { ref, file, state: "queued" };
  });
}

/**
 * Sends the photos one at a time. The API does no background work, so the batch advances while this
 * page is open. One at a time also lets the first board write the prompt cache the others read.
 */
export function useBatch(line: string, onBusy: (busy: boolean) => void, onFinished: () => void) {
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const batch = useRef<string | null>(null);
  const stopped = useRef(false);

  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  // Leaving the screen stops the batch after the current board.
  useEffect(() => {
    stopped.current = false;
    return () => {
      stopped.current = true;
    };
  }, []);

  const update = (ref: string, change: Partial<Item>) =>
    setItems((all) => all.map((i) => (i.ref === ref ? { ...i, ...change } : i)));

  async function run(todo: Item[], total: number) {
    setRunning(true);
    onBusy(true);
    setError(null);
    stopped.current = false;
    try {
      if (total > 1 && !batch.current) {
        const name = `Web upload, ${new Date().toLocaleString("en-US")}`;
        batch.current = await createBatch(line, name, total);
      }
      for (const item of todo) {
        if (stopped.current) break;
        update(item.ref, { state: "running", error: undefined });
        try {
          // A failed board is already stored, with its photo. Any other is sent (again): the API
          // recognizes a board it already has in the batch and does not pay for it twice.
          const inspection =
            item.inspection?.status === "failed"
              ? await retryInspection(item.inspection.id)
              : await inspectBoard(
                  item.file,
                  line,
                  batch.current ? { id: batch.current, boardRef: item.ref } : undefined,
                );
          update(item.ref, { state: "done", inspection });
        } catch (e) {
          update(item.ref, { state: "error", error: (e as Error).message });
          if (e instanceof ApiError && e.status === 429) break; // the next ones would fail too
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
      onBusy(false);
      onFinished();
    }
  }

  const unfinished = items.filter((i) => i.state !== "done" || i.inspection?.status === "failed");

  return {
    items,
    running,
    error,
    unfinished,
    start(files: File[]) {
      batch.current = null;
      const next = toItems(files);
      setItems(next);
      return run(next, next.length);
    },
    /** Boards that were not sent, got no answer or have no result. */
    resume: () => run(unfinished, items.length),
    stop: () => {
      stopped.current = true;
    },
    clear: () => {
      batch.current = null;
      setItems([]);
      setError(null);
    },
  };
}
