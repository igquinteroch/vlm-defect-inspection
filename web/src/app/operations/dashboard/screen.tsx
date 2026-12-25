"use client";

import { Download } from "lucide-react";
import { ToggleGroup } from "radix-ui";
import { useCallback, useState } from "react";

import { DefectTypesChart } from "@/components/defect-types-chart";
import { Help } from "@/components/help";
import { LineChart } from "@/components/line-chart";
import { LinePicker } from "@/components/line-picker";
import { QueryState } from "@/components/query-state";
import { Button, Fold, PageHeader, Sheet, tableClass, TableScroll } from "@/components/ui";
import type { Stats } from "@/lib/api/types";
import { useDataMode } from "@/lib/data-mode";
import { errorText } from "@/lib/errors";
import { formatCost, formatCount, formatDay, formatPercent, lineName } from "@/lib/format";
import { type T, usePreferences } from "@/lib/preferences";
import { useQuery } from "@/lib/use-query";

const trends = (t: T) =>
  ({
    review: {
      label: t("Sent to a person", "Enviadas a una persona"),
      value: (s: Stats) => s.review_rate,
      format: "percent",
    },
    confirmed: {
      label: t("Confirmed defects", "Defectos confirmados"),
      value: (s: Stats) => s.confirmed_defect_rate,
      format: "percent",
    },
    cost: {
      label: t("Cost per board", "Costo por placa"),
      value: (s: Stats) => s.cost_per_board_usd,
      format: "cost",
    },
    boards: {
      label: t("Boards", "Placas"),
      value: (s: Stats) => s.boards,
      format: "count",
    },
  }) as const;
type TrendKey = keyof ReturnType<typeof trends>;

/** The three numbers that say how the line is doing. The rest is in the table below. */
const tiles = (s: Stats, t: T) => [
  { label: t("Boards inspected", "Placas inspeccionadas"), value: formatCount(s.boards) },
  { label: t("Sent to a person", "Enviadas a una persona"), value: formatPercent(s.review_rate) },
  {
    label: t("Confirmed defects", "Defectos confirmados"),
    value: formatPercent(s.confirmed_defect_rate),
  },
];

function details(s: Stats, demo: boolean, t: T) {
  return [
    [t("Boards without a result", "Placas sin resultado"), formatCount(s.failed)],
    [
      t("Boards sent to a person", "Placas enviadas a una persona"),
      `${s.sent_to_review}, ${s.pending_review} ${t("still waiting", "todavía en espera")}`,
    ],
    [
      t("Boards an operator marked as defect", "Placas que un operador marcó con defecto"),
      formatCount(s.operator_defects),
    ],
    [
      t("The operator agreed with the AI", "El operador estuvo de acuerdo con la IA"),
      `${formatPercent(s.flags_confirmed_rate)} ${t(`(${s.confirmed_defects} of the ${s.flags_reviewed} boards it called defective and somebody reviewed; ${s.false_alarms} were false alarms)`, `(${s.confirmed_defects} de las ${s.flags_reviewed} placas que llamó defectuosas y alguien revisó; ${s.false_alarms} fueron falsas alarmas)`)}`,
    ],
    [
      t("Cost per board", "Costo por placa"),
      `${formatCost(s.cost_per_board_usd)}${demo ? t(" on average for these demo boards, not for the 562 of the evaluation", " en promedio en estas placas de demostración, no en las 562 de la evaluación") : ""}`,
    ],
    [t("Total cost", "Costo total"), formatCost(s.cost_usd, 2)],
  ];
}

export function DashboardScreen() {
  const { t, lang } = usePreferences();
  const { mode, source } = useDataMode();
  const onlyDemo = mode === "demo";
  const [exporting, setExporting] = useState<{ busy?: boolean; error?: string }>({});
  const [line, setLine] = useState<string | null>(null);
  const [trendKey, setTrendKey] = useState<TrendKey>("review");
  const load = useCallback(async () => {
    const [lines, metrics] = await Promise.all([source.lines(), source.metrics(line)]);
    return { lines: lines.map((l) => l.id), metrics, line };
  }, [source, line]);
  const query = useQuery(load);
  const trend = trends(t)[trendKey];

  /** A plain link cannot send the administration token, so the page downloads the file itself. */
  async function exportCsv() {
    setExporting({ busy: true });
    try {
      const url = URL.createObjectURL(await source.csv(line));
      const link = document.createElement("a");
      link.href = url;
      link.download = line ? `inspections-${line}.csv` : "inspections.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setExporting({});
    } catch (reason) {
      setExporting({ error: (reason as Error).message });
    }
  }

  return (
    <>
      <PageHeader
        title={t("Dashboard", "Indicadores")}
        actions={
          <div>
            <Button variant="secondary" disabled={exporting.busy} onClick={() => void exportCsv()}>
              <Download className="size-4" aria-hidden="true" />
              {exporting.busy ? t("Preparing…", "Preparando…") : t("Export CSV", "Exportar CSV")}
            </Button>
            {exporting.error && (
              <p role="alert" className="mt-1 text-sm text-defect">
                {errorText(exporting.error, t)}
              </p>
            )}
          </div>
        }
      >
        {onlyDemo
          ? t(
              "About 1 in 10 of these boards is defective, far more than on a real line.",
              "Cerca de 1 de cada 10 de estas placas tiene defecto, mucho más que en una línea real.",
            )
          : t(
              "Every board inspected so far, demo boards included.",
              "Todas las placas inspeccionadas hasta ahora, incluidas las de demostración.",
            )}
      </PageHeader>
      <QueryState query={query}>
        {({ lines, metrics, line: shown }) => (
          <div className="space-y-6">
            <LinePicker all lines={lines} value={line} onChange={setLine} />

            <dl className="grid gap-px overflow-hidden rounded-md border bg-rule sm:grid-cols-3">
              {tiles(metrics.summary.total, t).map(({ label, value }) => (
                <div key={label} className="flex flex-col bg-sheet px-5 py-4">
                  <dt className="order-2 text-ink-2">{label}</dt>
                  <dd className="order-1 text-4xl font-semibold">{value}</dd>
                </div>
              ))}
            </dl>

            <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <Sheet
                title={t("Trend by week", "Tendencia por semana")}
                note={
                  trendKey === "confirmed"
                    ? t(
                        "Some boards of the latest weeks still wait for a person, so their number can go up.",
                        "Algunas placas de las últimas semanas aún esperan a una persona, así que su número puede subir.",
                      )
                    : t(
                        "Weeks start on Monday, in the plant's time zone. The last one may be incomplete.",
                        "Las semanas empiezan en lunes, en la hora de la planta. La última puede estar incompleta.",
                      )
                }
              >
                <ToggleGroup.Root
                  type="single"
                  aria-label={t("Metric", "Métrica")}
                  value={trendKey}
                  onValueChange={(v) => v && setTrendKey(v as TrendKey)}
                  className="mb-4 flex flex-wrap gap-x-5"
                >
                  {Object.entries(trends(t)).map(([key, { label }]) => (
                    <ToggleGroup.Item
                      key={key}
                      value={key}
                      className="min-h-9 border-b-2 border-transparent text-sm text-ink-2 data-[state=on]:border-action data-[state=on]:font-medium data-[state=on]:text-ink"
                    >
                      {label}
                    </ToggleGroup.Item>
                  ))}
                </ToggleGroup.Root>
                <LineChart
                  title={`${trend.label} ${t("by week", "por semana")}`}
                  labelTitle={t("Week of", "Semana del")}
                  labels={metrics.trend.points.map((p) => formatDay(p.start, lang))}
                  series={[
                    {
                      name: trend.label,
                      color: "var(--color-series-1)",
                      values: metrics.trend.points.map((p) => trend.value(p)),
                    },
                  ]}
                  format={trend.format}
                />
              </Sheet>
              <Sheet
                title={t("Defects by type", "Defectos por tipo")}
                note={t(
                  "What the operator decided, or what the AI said if the board is still waiting.",
                  "Lo que decidió el operador, o lo que dijo la IA si la placa sigue en espera.",
                )}
              >
                <DefectTypesChart rows={metrics.defect_types} allLines={lines} line={shown} />
              </Sheet>
            </div>

            <Fold
              title={t("All the numbers", "Todos los números")}
              note={t(
                "Cost, false alarms and each model of board",
                "Costo, falsas alarmas y cada modelo de placa",
              )}
            >
              <dl className="mb-6 grid gap-x-8 gap-y-3 sm:grid-cols-2">
                {details(metrics.summary.total, onlyDemo, t).map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-sm text-ink-2">{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <TableScroll
                label={t("Numbers of each model of board", "Números de cada modelo de placa")}
              >
                <table className={tableClass}>
                  <thead>
                    <tr>
                      <th scope="col">{t("Board model", "Modelo de placa")}</th>
                      <th scope="col">{t("Boards", "Placas")}</th>
                      <th scope="col">{t("Sent to a person", "Enviadas a una persona")}</th>
                      <th scope="col">{t("Confirmed defects", "Defectos confirmados")}</th>
                      <th scope="col">
                        {t("False alarms", "Falsas alarmas")}
                        <Help term="falseAlarm" />
                      </th>
                      <th scope="col">{t("Operator agreed", "Operador de acuerdo")}</th>
                      <th scope="col">
                        {t("Cost per board", "Costo por placa")}
                        <Help term="cost" />
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {metrics.summary.by_line.map((s) => (
                      <tr key={s.product_line_id}>
                        <th scope="row">{lineName(s.product_line_id)}</th>
                        <td>{formatCount(s.boards)}</td>
                        <td>{formatPercent(s.review_rate)}</td>
                        <td>{formatPercent(s.confirmed_defect_rate)}</td>
                        <td>{s.false_alarms}</td>
                        <td>{formatPercent(s.flags_confirmed_rate)}</td>
                        <td>{formatCost(s.cost_per_board_usd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
              <p className="mt-3 max-w-2xl text-sm text-ink-2">
                {t(
                  "“Operator agreed” only counts boards that the AI called defective and a person has already reviewed. It does not say how many defects it missed.",
                  "“Operador de acuerdo” solo cuenta las placas que la IA llamó defectuosas y que una persona ya revisó. No dice cuántos defectos se le escaparon.",
                )}
              </p>
            </Fold>
          </div>
        )}
      </QueryState>
    </>
  );
}
