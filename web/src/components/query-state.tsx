"use client";

import type { ReactNode } from "react";

import { useDataMode } from "@/lib/data-mode";

import { Button, Notice } from "./ui";

/** Loading and error states shared by every screen that reads data. */
export function QueryState<T>({
  query,
  children,
}: {
  query: { data?: T; error?: string; loading: boolean; reload: () => void };
  children: (data: T) => ReactNode;
}) {
  const { mode, setMode } = useDataMode();
  if (query.error && !query.loading) {
    return (
      <Notice tone="error" title="This could not be loaded">
        <p>{query.error}</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <Button variant="secondary" onClick={query.reload}>
            Try again
          </Button>
          {mode === "live" && (
            <Button variant="secondary" onClick={() => setMode("demo")}>
              Go back to demo data
            </Button>
          )}
        </div>
      </Notice>
    );
  }
  if (query.data === undefined) {
    return (
      <p role="status" className="py-10 text-ink-2">
        Loading…
      </p>
    );
  }
  return (
    <div aria-busy={query.loading} className={query.loading ? "opacity-60" : undefined}>
      {children(query.data)}
    </div>
  );
}
