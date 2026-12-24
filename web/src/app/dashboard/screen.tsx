"use client";

import { Download } from "lucide-react";
import { ToggleGroup } from "radix-ui";
import { useCallback, useState } from "react";

import { DefectTypesChart } from "@/components/defect-types-chart";
import { LineChart } from "@/components/line-chart";
import { LinePicker } from "@/components/line-picker";
import { QueryState } from "@/components/query-state";
import { Button, PageHeader, Sheet, tableClass, TableScroll } from "@/components/ui";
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

function tiles(s: Stats, demo: boolean) {
  return [
    {
      label: "Boards inspected",
      value: formatCount(s.boards),
      note: s.failed ? `${s.failed} without a result` : "All with a result",
    },
    {
      label: "Sent to review",
      value: formatPercent(s.review_rate),
      note: `${s.sent_to_review} boards, ${s.pending_review} still waiting`,
    },
    {
      label: "Confirmed defect rate",
      value: formatPercent(s.confirmed_defect_rate),
      note: `${s.operator_defects} boards an operator marked as defect`,
    },
    {
      label: "Cost per board",
      value: formatCost(s.cost_per_board_usd),
      note: demo
        ? `Average of this demo sample, not of the 562-board evaluation. ${formatCost(s.cost_usd, 2)} in total`
        : `${formatCost(s.cost_usd, 2)} in total`,
    },
    {
      label: "Flags confirmed by operator",
      value: formatPercent(s.flags_confirmed_rate),
      note: `${s.confirmed_defects} of ${s.flags_reviewed} reviewed flags, ${s.false_alarms} false alarms`,
    },
  ];
}

export function DashboardScreen() {
  const { mode, source, access } = useDataMode();
  // Visitors of the live demo read the demo boards too.
  const onlyDemo = mode === "demo" || !access?.admin;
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
          ? "About 1 in 10 of these boards is defective, far more than on a real line, so the demo has something to show."
          : "Everything the backend has inspected, demo boards included."}
      </PageHeader>
      <QueryState query={query}>
        {({ lines, metrics, line: shown }) => (
          <div className="space-y-6">
            <LinePicker all lines={lines} value={line} onChange={setLine} />

            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border bg-rule md:grid-cols-6 xl:grid-cols-5">
              {tiles(metrics.summary.total, onlyDemo).map(({ label, value, note }, i) => (
                <div
                  key={label}
                  className={`bg-sheet p-4 ${i < 3 ? "md:col-span-2" : "md:col-span-3"} ${i === 4 ? "col-span-2" : ""} xl:col-span-1`}
                >
                  <dt className="text-sm font-medium">{label}</dt>
                  <dd className="mt-1 text-[1.75rem] leading-tight font-semibold">{value}</dd>
                  <dd className="mt-1 text-sm text-ink-2">{note}</dd>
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

            <Sheet title="By product line">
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
            </Sheet>
          </div>
        )}
      </QueryState>
    </>
  );
}
