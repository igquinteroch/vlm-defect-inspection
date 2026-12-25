"use client";

import { Download } from "lucide-react";
import { ToggleGroup } from "radix-ui";
import { useCallback, useState } from "react";

import { DefectTypesChart } from "@/components/defect-types-chart";
import { LineChart } from "@/components/line-chart";
import { LinePicker } from "@/components/line-picker";
import { QueryState } from "@/components/query-state";
import { Button, Fold, PageHeader, Sheet, tableClass, TableScroll } from "@/components/ui";
import type { Stats } from "@/lib/api/types";
import { useDataMode } from "@/lib/data-mode";
import { formatCost, formatCount, formatDay, formatPercent, lineName } from "@/lib/format";
import { useQuery } from "@/lib/use-query";

const TRENDS = {
  review: { label: "Sent to review", value: (s: Stats) => s.review_rate, format: "percent" },
  confirmed: {
    label: "Confirmed defects",
    value: (s: Stats) => s.confirmed_defect_rate,
    format: "percent",
  },
  cost: { label: "Cost per board", value: (s: Stats) => s.cost_per_board_usd, format: "cost" },
  boards: {
    label: "Boards",
    value: (s: Stats) => s.boards,
    format: "count",
  },
} as const;
type TrendKey = keyof typeof TRENDS;

/** The three numbers that say how the line is doing. The rest is in the table below. */
const tiles = (s: Stats) => [
  { label: "Boards inspected", value: formatCount(s.boards) },
  { label: "Sent to a person", value: formatPercent(s.review_rate) },
  { label: "Confirmed defects", value: formatPercent(s.confirmed_defect_rate) },
];

function details(s: Stats, demo: boolean) {
  return [
    ["Boards without a result", formatCount(s.failed)],
    ["Boards sent to review", `${s.sent_to_review}, ${s.pending_review} still waiting`],
    ["Boards an operator marked as defect", formatCount(s.operator_defects)],
    [
      "Flags confirmed by operator",
      `${formatPercent(s.flags_confirmed_rate)} (${s.confirmed_defects} of ${s.flags_reviewed} reviewed flags, ${s.false_alarms} false alarms)`,
    ],
    [
      "Cost per board",
      `${formatCost(s.cost_per_board_usd)}${demo ? ", average of this demo sample and not of the 562-board evaluation" : ""}`,
    ],
    ["Total cost", formatCost(s.cost_usd, 2)],
  ];
}

export function DashboardScreen() {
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
  const trend = TRENDS[trendKey];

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
        title="Dashboard"
        actions={
          <div>
            <Button variant="secondary" disabled={exporting.busy} onClick={() => void exportCsv()}>
              <Download className="size-4" aria-hidden="true" />
              {exporting.busy ? "Preparing…" : "Export CSV"}
            </Button>
            {exporting.error && (
              <p role="alert" className="mt-1 text-sm text-defect">
                {exporting.error}
              </p>
            )}
          </div>
        }
      >
        {onlyDemo
          ? "About 1 in 10 of these boards is defective, far more than on a real line."
          : "Everything the backend has inspected, demo boards included."}
      </PageHeader>
      <QueryState query={query}>
        {({ lines, metrics, line: shown }) => (
          <div className="space-y-6">
            <LinePicker all lines={lines} value={line} onChange={setLine} />

            <dl className="grid gap-px overflow-hidden rounded-md border bg-rule sm:grid-cols-3">
              {tiles(metrics.summary.total).map(({ label, value }) => (
                <div key={label} className="flex flex-col bg-sheet px-5 py-4">
                  <dt className="order-2 text-ink-2">{label}</dt>
                  <dd className="order-1 text-4xl font-semibold">{value}</dd>
                </div>
              ))}
            </dl>

            <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <Sheet
                title="Trend by week"
                note={
                  trendKey === "confirmed"
                    ? "Boards still waiting are not confirmed, so the latest weeks look lower than they are."
                    : "Weeks start on Monday, in the plant's time zone. The last one may be incomplete."
                }
              >
                <ToggleGroup.Root
                  type="single"
                  aria-label="Metric"
                  value={trendKey}
                  onValueChange={(v) => v && setTrendKey(v as TrendKey)}
                  className="mb-4 flex flex-wrap gap-x-5"
                >
                  {Object.entries(TRENDS).map(([key, { label }]) => (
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
                  title={`${trend.label} by week`}
                  labelTitle="Week of"
                  labels={metrics.trend.points.map((p) => formatDay(p.start))}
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
                title="Defects by type"
                note="Uses the operator's decision, or the system's for boards still waiting."
              >
                <DefectTypesChart rows={metrics.defect_types} allLines={lines} line={shown} />
              </Sheet>
            </div>

            <Fold title="All the numbers" note="Cost, flags confirmed and each product line">
              <dl className="mb-6 grid gap-x-8 gap-y-3 sm:grid-cols-2">
                {details(metrics.summary.total, onlyDemo).map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-sm text-ink-2">{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <TableScroll label="Metrics by product line">
                <table className={tableClass}>
                  <thead>
                    <tr>
                      <th scope="col">Line</th>
                      <th scope="col">Boards</th>
                      <th scope="col">Sent to review</th>
                      <th scope="col">Confirmed defects</th>
                      <th scope="col">False alarms</th>
                      <th scope="col">Flags confirmed</th>
                      <th scope="col">Cost per board</th>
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
                Flags confirmed is the share of reviewed defect flags that the operator confirmed.
                It is not the system&apos;s accuracy.
              </p>
            </Fold>
          </div>
        )}
      </QueryState>
    </>
  );
}
