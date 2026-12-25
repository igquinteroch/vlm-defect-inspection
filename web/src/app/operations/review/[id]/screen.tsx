"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";

import { BoardImage } from "@/components/board-image";
import { QueryState } from "@/components/query-state";
import { Field, FieldGrid, Report, TechnicalDetails } from "@/components/report";
import { buttonClass } from "@/components/ui";
import { VerdictBadge } from "@/components/verdict";
import type { Inspection } from "@/lib/api/types";
import { useDataMode } from "@/lib/data-mode";
import { boardName, capitalize, formatDateTime, lineName } from "@/lib/format";
import { useHeatmap } from "@/lib/use-heatmap";
import { useQuery } from "@/lib/use-query";

import { DecisionForm } from "./decision-form";

function Decision({
  inspection: i,
  next,
  fresh,
}: {
  inspection: Inspection;
  next: string | null;
  fresh: boolean;
}) {
  const { mode } = useDataMode();
  if (!i.review) return null;
  return (
    <section aria-label="Operator decision" className="overflow-hidden rounded-md border bg-sheet">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
        <h2 className="font-semibold">Operator decision</h2>
        <VerdictBadge verdict={i.review.verdict} size="lg" />
      </div>
      <div className="border-t">
        <FieldGrid>
          <Field label="Operator">{i.review.operator}</Field>
          <Field label="Decided">{formatDateTime(i.review.created_at)}</Field>
          {i.review.defect_type && (
            <Field label="Defect type">{capitalize(i.review.defect_type)}</Field>
          )}
          <Field label="Comment">{i.review.comment || "–"}</Field>
        </FieldGrid>
      </div>
      {fresh && (
        <div role="status" className="border-t px-4 py-3.5">
          <p className="font-medium">Decision saved.</p>
          {mode === "demo" && (
            <p className="text-sm text-ink-2">
              Only in this browser. The dashboard does not change.
            </p>
          )}
          <Link
            href={next ? `/operations/review/${next}` : "/operations"}
            className={`mt-3 ${buttonClass("primary")}`}
          >
            {next ? "Next board" : "Back to the queue"}
          </Link>
        </div>
      )}
    </section>
  );
}

/** With the technical details below, because the score arrives with the heatmap. */
function Photo({ inspection }: { inspection: Inspection }) {
  const { inspection: i, generating, failed, retry } = useHeatmap(inspection);
  return (
    <div className="space-y-4">
      <BoardImage inspection={i} generating={generating} onRetry={failed ? retry : undefined} />
      <TechnicalDetails inspection={i} />
    </div>
  );
}

export function ReviewScreen({ id }: { id: string }) {
  const { source } = useDataMode();
  const [saved, setSaved] = useState<Inspection | null>(null);
  const load = useCallback(async () => {
    const [inspection, lines, pending] = await Promise.all([
      source.inspection(id),
      source.lines(),
      source.pending(null),
    ]);
    return {
      inspection,
      line: lines.find((l) => l.id === inspection.product_line_id),
      next: pending.items.find((i) => i.id !== id)?.id ?? null,
    };
  }, [source, id]);
  const query = useQuery(load);

  return (
    <>
      <Link
        href="/operations"
        className="mb-4 inline-flex items-center gap-1.5 text-action underline underline-offset-2"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Review queue
      </Link>
      <QueryState query={query}>
        {({ inspection, line, next }) => {
          const board = saved ?? inspection;
          return (
            <>
              <h1 className="mb-5 text-[1.75rem] leading-tight font-semibold break-words">
                {lineName(board.product_line_id)} board {boardName(board)}
              </h1>
              <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
                <Photo inspection={board} />
                <div className="space-y-6">
                  <Report inspection={board} />
                  {board.review ? (
                    <Decision inspection={board} next={next} fresh={saved !== null} />
                  ) : (
                    <DecisionForm
                      inspection={board}
                      defectTypes={line?.defect_types ?? []}
                      onSaved={setSaved}
                    />
                  )}
                </div>
              </div>
            </>
          );
        }}
      </QueryState>
    </>
  );
}
