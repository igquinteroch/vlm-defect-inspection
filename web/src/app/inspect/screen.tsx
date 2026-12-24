"use client";

import { useCallback, useState } from "react";

import { LinePicker } from "@/components/line-picker";
import { QueryState } from "@/components/query-state";
import { PageHeader } from "@/components/ui";
import { useDataMode } from "@/lib/data-mode";
import { useQuery } from "@/lib/use-query";

import { DemoInspect } from "./demo-inspect";
import { LiveInspect } from "./live-inspect";

export function InspectScreen() {
  const { mode, source } = useDataMode();
  const lines = useQuery(useCallback(() => source.lines(), [source]));
  const [chosen, setLine] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <>
      <PageHeader title="Inspect boards">
        {mode === "demo"
          ? "Choose a product line and open a board to see what the system reported."
          : "Choose a product line and send one photo, or up to 50 as a batch."}
      </PageHeader>
      <QueryState query={lines}>
        {(all) => {
          const active = all.filter((l) => l.active);
          const line = active.find((l) => l.id === chosen) ?? active[0];
          if (!line) return <p>No product line is active. Turn one on in Settings.</p>;
          return (
            <>
              <LinePicker
                lines={active.map((l) => l.id)}
                value={line.id}
                onChange={setLine}
                disabled={busy}
              />
              <div className="mt-6">
                {mode === "demo" ? (
                  <DemoInspect key={line.id} line={line} />
                ) : (
                  <LiveInspect key={line.id} line={line} onBusy={setBusy} />
                )}
              </div>
            </>
          );
        }}
      </QueryState>
    </>
  );
}
