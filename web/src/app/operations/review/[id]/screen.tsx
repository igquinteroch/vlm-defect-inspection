"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useCallback, useState } from "react";

import { BoardImage } from "@/components/board-image";
import { QueryState } from "@/components/query-state";
import { Field, FieldGrid, Report, TechnicalDetails } from "@/components/report";
import { buttonClass } from "@/components/ui";
import { VerdictBadge } from "@/components/verdict";
import { WithPhoto } from "@/components/with-photo";
import type { Inspection } from "@/lib/api/types";
import { useDataMode } from "@/lib/data-mode";
import { boardName, capitalize, formatDateTime, lineName, typeName } from "@/lib/format";
import { usePreferences } from "@/lib/preferences";
import { useHeatmap } from "@/lib/use-heatmap";
import { useQuery } from "@/lib/use-query";

import { DecisionForm } from "./decision-form";

/** Written by scripts/import_demo.py in every simulated decision. */
const COMMENTS_ES: Record<string, string> = {
  "Simulated from the VisA label.": "Simulado a partir de la etiqueta de VisA.",
};

function Decision({
  inspection: i,
  next,
  fresh,
}: {
  inspection: Inspection;
  next: string | null;
  fresh: boolean;
}) {
  const { t, lang } = usePreferences();
  const { mode } = useDataMode();
  if (!i.review) return null;
  return (
    <section
      aria-label={t("Operator decision", "Decisión del operador")}
      className="overflow-hidden rounded-md border bg-sheet"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
        <h2 className="font-semibold">{t("Operator decision", "Decisión del operador")}</h2>
        <VerdictBadge verdict={i.review.verdict} size="lg" />
      </div>
      <div className="border-t">
        <FieldGrid>
          <Field label={t("Operator", "Operador")}>
            {i.review.operator === "Demo operator (simulated)"
              ? t(i.review.operator, "Operador de demostración (simulado)")
              : i.review.operator}
          </Field>
          <Field label={t("Decided", "Fecha")}>{formatDateTime(i.review.created_at, lang)}</Field>
          {i.review.defect_type && (
            <Field label={t("Defect type", "Tipo de defecto")}>
              {capitalize(typeName(i.review.defect_type, t))}
            </Field>
          )}
          <Field label={t("Comment", "Comentario")}>
            {COMMENTS_ES[i.review.comment ?? ""]
              ? t(i.review.comment, COMMENTS_ES[i.review.comment ?? ""]!)
              : i.review.comment || "–"}
          </Field>
        </FieldGrid>
      </div>
      {fresh && (
        <div role="status" className="border-t px-4 py-3.5">
          <p className="font-medium">{t("Decision saved.", "Decisión guardada.")}</p>
          {mode === "demo" && (
            <p className="text-sm text-ink-2">
              {t(
                "Only in this browser. The dashboard does not change.",
                "Solo en este navegador. Los indicadores no cambian.",
              )}
            </p>
          )}
          <Link
            href={next ? `/operations/review/${next}` : "/operations"}
            className={`mt-3 ${buttonClass("primary")}`}
          >
            {next ? t("Next board", "Siguiente placa") : t("Back to the queue", "Volver a la cola")}
          </Link>
        </div>
      )}
    </section>
  );
}

/** The decision goes under the report. The technical details are last: they are not needed for it. */
function Board({ inspection, children }: { inspection: Inspection; children: ReactNode }) {
  const { inspection: i, generating, failed, retry } = useHeatmap(inspection);
  return (
    <WithPhoto
      report={<Report inspection={i} />}
      photo={
        <BoardImage inspection={i} generating={generating} onRetry={failed ? retry : undefined} />
      }
    >
      {children}
      <TechnicalDetails inspection={i} />
    </WithPhoto>
  );
}

export function ReviewScreen({ id }: { id: string }) {
  const { t } = usePreferences();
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
        {t("Review queue", "Cola de revisión")}
      </Link>
      <QueryState query={query}>
        {({ inspection, line, next }) => {
          const board = saved ?? inspection;
          return (
            <>
              <h1 className="mb-5 text-[1.75rem] leading-tight font-semibold break-words">
                {t(
                  `${lineName(board.product_line_id)} board ${boardName(board)}`,
                  `Placa ${boardName(board)} de ${lineName(board.product_line_id)}`,
                )}
              </h1>
              <Board inspection={board}>
                {board.review ? (
                  <Decision inspection={board} next={next} fresh={saved !== null} />
                ) : (
                  <DecisionForm
                    inspection={board}
                    defectTypes={line?.defect_types ?? []}
                    onSaved={setSaved}
                  />
                )}
              </Board>
            </>
          );
        }}
      </QueryState>
    </>
  );
}
