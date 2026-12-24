"use client";

import { useCallback, useRef, useState } from "react";

import { InspectionDetail } from "@/components/inspection-detail";
import { QueryState } from "@/components/query-state";
import { Button, Notice, Sheet } from "@/components/ui";
import { VerdictBadge } from "@/components/verdict";
import { sampleBoards } from "@/lib/api/demo";
import type { ProductLine } from "@/lib/api/types";
import { useDataMode } from "@/lib/data-mode";
import { boardName, capitalize } from "@/lib/format";
import { useQuery } from "@/lib/use-query";

/** Why there is no upload here, and what the visitor can do about it. */
function LiveStatus() {
  const { backend, offlineReason, setMode, checkAgain } = useDataMode();
  if (backend === "online") {
    return (
      <Notice title="Want to inspect your own photo?">
        <p>The live backend is connected. Its results are new and are stored in its database.</p>
        <Button variant="secondary" className="mt-3" onClick={() => setMode("live")}>
          Switch to live
        </Button>
      </Notice>
    );
  }
  return (
    <Notice title={backend === "offline" ? "Live inspection is off" : "Activating live mode…"}>
      <p role="status">
        {backend === "offline"
          ? `${offlineReason} The rest of the demo works without it.`
          : "The backend sleeps when nobody uses it and is starting now. This can take a minute. Meanwhile, the demo works without it."}
      </p>
      {backend === "offline" && (
        <Button variant="secondary" className="mt-3" onClick={checkAgain}>
          Check again
        </Button>
      )}
    </Notice>
  );
}

export function DemoInspect({ line }: { line: ProductLine }) {
  const samples = useQuery(useCallback(() => sampleBoards(line.id), [line.id]));
  const [selected, setSelected] = useState<string | null>(null);
  const detail = useRef<HTMLDivElement>(null);

  return (
    <QueryState query={samples}>
      {(boards) => {
        const current = boards.find((b) => b.id === selected) ?? boards[0];
        return (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
            <div className="space-y-4">
              <Sheet
                title="Sample boards"
                note="Stored results from the evaluation. Nothing runs now."
              >
                <ul className="-m-4 divide-y sm:-m-5">
                  {boards.map((b) => (
                    <li key={b.id}>
                      <button
                        type="button"
                        aria-pressed={b.id === current?.id}
                        onClick={() => {
                          setSelected(b.id);
                          // On a phone the result is below the list.
                          if (window.innerWidth < 1024) detail.current?.scrollIntoView();
                        }}
                        className="flex w-full items-center gap-3 border-l-[3px] border-transparent p-3 text-left hover:bg-well aria-pressed:border-action aria-pressed:bg-well"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={b.image_url}
                          alt=""
                          className="h-12 w-16 rounded-sm object-cover"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block font-mono text-sm">{boardName(b)}</span>
                          <span className="block truncate text-sm text-ink-2">
                            {b.defect_type ? capitalize(b.defect_type) : "No defect found"}
                          </span>
                        </span>
                        <VerdictBadge verdict={b.verdict} />
                      </button>
                    </li>
                  ))}
                </ul>
              </Sheet>
              <LiveStatus />
            </div>
            <div ref={detail} className="scroll-mt-18">
              {current && <InspectionDetail inspection={current} />}
            </div>
          </div>
        );
      }}
    </QueryState>
  );
}
