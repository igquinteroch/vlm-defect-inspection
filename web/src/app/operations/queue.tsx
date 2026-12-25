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
import { boardName, capitalize, formatDateTime, lineName, typeName } from "@/lib/format";
import { usePreferences } from "@/lib/preferences";
import { useQuery } from "@/lib/use-query";
import { useReportText } from "@/lib/use-report-text";

function BoardList({ boards, total }: { boards: Inspection[]; total: number }) {
  const { t, lang } = usePreferences();
  const { read, note } = useReportText(boards);
  return (
    <>
      {note && <p className="mb-3 text-sm text-ink-2">{note}</p>}
      <ul className="divide-y rounded-md border bg-sheet">
        {boards.map((i) => (
          <li key={i.id}>
            <Link
              href={`/operations/review/${i.id}`}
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
                  <span className="text-sm text-ink-2">{formatDateTime(i.created_at, lang)}</span>
                </span>
                <span
                  lang={i.status === "failed" ? undefined : read(i).lang}
                  className="mt-0.5 line-clamp-5 font-medium sm:line-clamp-3"
                >
                  {i.status === "failed"
                    ? t(
                        "The system gave no result for this board.",
                        "El sistema no dio resultado para esta placa.",
                      )
                    : read(i).description}
                </span>
              </span>
              <span className="col-span-2 flex flex-wrap gap-x-5 gap-y-1 text-sm sm:col-span-1 sm:flex-col sm:items-end">
                <span className="flex items-center gap-2">
                  <span className="text-ink-2">{t("AI", "IA")}</span>{" "}
                  <VerdictBadge verdict={i.verdict} />
                </span>
                {i.defect_type && (
                  <span className="rounded-sm border px-2 py-0.5 text-ink-2">
                    {capitalize(typeName(i.defect_type, t))}
                  </span>
                )}
                {i.review && (
                  <span className="flex items-center gap-2">
                    <span className="text-ink-2">{t("Operator", "Operador")}</span>{" "}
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
          {t(`Showing ${boards.length} of ${total}.`, `Se muestran ${boards.length} de ${total}.`)}
        </p>
      )}
    </>
  );
}

export function ReviewQueueScreen() {
  const { t } = usePreferences();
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
      <PageHeader title={t("Review queue", "Cola de revisión")}>
        {t(
          "A board waits here when the AI sees a defect in it or cannot decide (“uncertain”). An operator looks at it and has the last word.",
          "Aquí espera cada placa en la que la IA ve un defecto o no puede decidir (“dudoso”). Un operador la revisa y tiene la última palabra.",
        )}
      </PageHeader>
      <QueryState query={query}>
        {({ lines, pending, reviewed, changed }) => (
          <Tabs.Root defaultValue="pending">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
              <LinePicker all lines={lines.map((l) => l.id)} value={line} onChange={setLine} />
              <Tabs.List aria-label={t("Boards", "Placas")} className="flex gap-6">
                {(
                  [
                    ["pending", t("Waiting", "En espera"), pending.total],
                    ["reviewed", t("Reviewed", "Revisadas"), reviewed.total],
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
                  <p className="mb-3 text-sm text-ink-2">
                    {t("Oldest first.", "Primero las más antiguas.")}
                  </p>
                  <BoardList boards={pending.items} total={pending.total} />
                </>
              ) : (
                <p className="rounded-md border bg-sheet p-8 text-center">
                  {t(
                    "No boards are waiting. New ones appear here when the AI finds something.",
                    "No hay placas en espera. Las nuevas aparecen aquí cuando la IA encuentra algo.",
                  )}
                </p>
              )}
            </Tabs.Content>
            <Tabs.Content value="reviewed">
              {reviewed.items.length > 0 ? (
                <>
                  <p className="mb-3 text-sm text-ink-2">
                    {t("Newest first.", "Primero las más recientes.")}
                    {mode === "demo" &&
                      ` ${t("Past operators are simulated: they always give the right answer.", "Los operadores anteriores son simulados: siempre dan la respuesta correcta.")}`}
                  </p>
                  <BoardList boards={reviewed.items} total={reviewed.total} />
                </>
              ) : (
                <p className="rounded-md border bg-sheet p-8 text-center">
                  {t("No decisions yet.", "Todavía no hay decisiones.")}
                </p>
              )}
            </Tabs.Content>
            {changed && (
              <div className="mt-6 flex flex-wrap items-center gap-4 text-sm text-ink-2">
                <p>
                  {t(
                    "Your decisions are stored only in this browser and do not change the dashboard.",
                    "Tus decisiones se guardan solo en este navegador y no cambian los indicadores.",
                  )}
                </p>
                <Button
                  variant="secondary"
                  onClick={() => {
                    clearVisitorDecisions();
                    query.reload();
                  }}
                >
                  {t("Undo my decisions", "Deshacer mis decisiones")}
                </Button>
              </div>
            )}
          </Tabs.Root>
        )}
      </QueryState>
    </>
  );
}
