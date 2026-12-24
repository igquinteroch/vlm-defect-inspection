"use client";

import Link from "next/link";
import { Tabs } from "radix-ui";
import { useCallback, useState } from "react";

import { LinePicker } from "@/components/line-picker";
import { QueryState } from "@/components/query-state";
import { Button, PageHeader } from "@/components/ui";
import { VerdictBadge } from "@/components/verdict";
import { clearVisitorDecisions, hasVisitorDecisions } from "@/lib/api/demo";
import type { Inspection } from "@/lib/api/types";
import { useDataMode } from "@/lib/data-mode";
import { boardName, capitalize, formatDateTime, lineName } from "@/lib/format";
import { useQuery } from "@/lib/use-query";

function BoardList({ boards, total }: { boards: Inspection[]; total: number }) {
  return (
    <>
      <ul className="divide-y rounded-md border bg-sheet">
        {boards.map((i) => (
          <li key={i.id}>
            <Link
              href={`/review/${i.id}`}
              className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-4 gap-y-2 p-3 hover:bg-well sm:grid-cols-[7rem_minmax(0,1fr)_auto] sm:items-center sm:p-4"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={i.image_url}
                alt=""
                loading="lazy"
                className="aspect-[4/3] w-full rounded-sm object-cover"
              />
              <span className="min-w-0">
                <span className="flex flex-wrap items-baseline gap-x-3">
                  <span className="font-mono text-sm font-medium break-all">
                    {lineName(i.product_line_id)} {boardName(i)}
                  </span>
                  <span className="text-sm text-ink-2">{formatDateTime(i.created_at)}</span>
                </span>
                <span className="mt-0.5 block font-medium">
                  {i.status === "failed"
                    ? "The system gave no result"
                    : capitalize(i.defect_type ?? "Not sure")}
                </span>
                <span className="line-clamp-2 text-sm text-ink-2">
                  {i.location ?? i.description}
                </span>
              </span>
              <span className="col-span-2 flex flex-wrap gap-x-5 gap-y-1 text-sm sm:col-span-1 sm:flex-col sm:items-end">
                <span className="flex items-center gap-2">
                  <span className="text-ink-2">System</span> <VerdictBadge verdict={i.verdict} />
                </span>
                {i.review && (
                  <span className="flex items-center gap-2">
                    <span className="text-ink-2">Operator</span>{" "}
                    <VerdictBadge verdict={i.review.verdict} />
                  </span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {total > boards.length && (
        <p className="mt-3 text-sm text-ink-2">
          Showing {boards.length} of {total}.
        </p>
      )}
    </>
  );
}

export function ReviewQueueScreen() {
  const { mode, source } = useDataMode();
  const [line, setLine] = useState<string | null>(null);
  const load = useCallback(async () => {
    const [lines, pending, reviewed] = await Promise.all([
      source.lines(),
      source.pending(line),
      source.reviewed(line),
    ]);
    return { lines, pending, reviewed, changed: mode === "demo" && hasVisitorDecisions() };
  }, [source, line, mode]);
  const query = useQuery(load);

  return (
    <>
      <PageHeader title="Review queue">
        Every board the system did not pass waits here for an operator. The operator&apos;s decision
        is the final one.
      </PageHeader>
      <QueryState query={query}>
        {({ lines, pending, reviewed, changed }) => (
          <Tabs.Root defaultValue="pending">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
              <LinePicker all lines={lines.map((l) => l.id)} value={line} onChange={setLine} />
              <Tabs.List aria-label="Boards" className="flex gap-6">
                {(
                  [
                    ["pending", "Waiting", pending.total],
                    ["reviewed", "Reviewed", reviewed.total],
                  ] as const
                ).map(([value, label, total]) => (
                  <Tabs.Trigger
                    key={value}
                    value={value}
                    className="min-h-11 border-b-2 border-transparent text-ink-2 data-[state=active]:border-action data-[state=active]:font-medium data-[state=active]:text-ink"
                  >
                    {label} ({total})
                  </Tabs.Trigger>
                ))}
              </Tabs.List>
            </div>
            <Tabs.Content value="pending">
              {pending.items.length > 0 ? (
                <>
                  <p className="mb-3 text-sm text-ink-2">Oldest first.</p>
                  <BoardList boards={pending.items} total={pending.total} />
                </>
              ) : (
                <p className="rounded-md border bg-sheet p-8 text-center">
                  No boards are waiting. New ones appear here when the system flags them.
                </p>
              )}
            </Tabs.Content>
            <Tabs.Content value="reviewed">
              {reviewed.items.length > 0 ? (
                <>
                  <p className="mb-3 text-sm text-ink-2">
                    Newest first.
                    {mode === "demo" &&
                      " Past operators are simulated: they copy the dataset's labels."}
                  </p>
                  <BoardList boards={reviewed.items} total={reviewed.total} />
                </>
              ) : (
                <p className="rounded-md border bg-sheet p-8 text-center">No decisions yet.</p>
              )}
            </Tabs.Content>
            {changed && (
              <div className="mt-6 flex flex-wrap items-center gap-4 text-sm text-ink-2">
                <p>
                  Your decisions are stored only in this browser and do not change the dashboard.
                </p>
                <Button
                  variant="secondary"
                  onClick={() => {
                    clearVisitorDecisions();
                    query.reload();
                  }}
                >
                  Undo my decisions
                </Button>
              </div>
            )}
          </Tabs.Root>
        )}
      </QueryState>
    </>
  );
}
