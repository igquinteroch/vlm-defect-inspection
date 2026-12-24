import type { Metadata } from "next";

import { LineChart } from "@/components/line-chart";
import { TradeoffChart } from "@/components/tradeoff-chart";
import { ExternalLink, PageHeader, Sheet, tableClass, TableScroll } from "@/components/ui";
import { formatCost, formatPercent, lineName, MODEL_NAMES } from "@/lib/format";
import { DECISIONS_URL, MODELS_URL, REPO_URL } from "@/lib/links";
import {
  caught,
  LINES,
  type Mode,
  MODES,
  opusResult,
  result,
  type ResultRow,
  results,
  workload,
} from "@/lib/results";

export const metadata: Metadata = { title: "Results" };

const WHAT_IT_DOES: Record<Mode, string> = {
  patchcore_only: "The anomaly score alone decides. No language model.",
  vlm_only: "Claude sees the photo and nothing else.",
  vlm_fewshot: "Claude also sees two photos of good boards. Default in the app.",
  hybrid: "PatchCore filters first. Claude sees only the boards it flags.",
};

const SETTINGS: [string, string][] = [
  ["main", "98% (used)"],
  ["recall_95%", "95%"],
  ["recall_90%", "90%"],
  ["recall_80%", "80%"],
  ["anomalib", "Default 0.5"],
];

const setting = (name: string, mode: Mode) => {
  const row = results.sensitivity.find((s) => s.setting === name && s.mode === mode);
  if (!row) throw new Error(`No sensitivity results for ${name}`);
  return row;
};

const MODEL = MODEL_NAMES[results.models.main] ?? results.models.main;
const OPUS = MODEL_NAMES[results.models.opus] ?? results.models.opus;

/** Bold and marked when it meets the client's target, so it does not depend on colour. */
function Target({ value, met }: { value: string; met: boolean }) {
  return met ? (
    <strong className="font-semibold whitespace-nowrap text-ok">
      {value} <span aria-hidden="true">✓</span>
      <span className="sr-only">meets the target</span>
    </strong>
  ) : (
    value
  );
}
const recall = (r: ResultRow) => (
  <Target value={formatPercent(r.recall)} met={r.recall >= results.targets.recall} />
);
const falseAlarms = (r: ResultRow) => (
  <Target
    value={formatPercent(r.false_alarm_rate)}
    met={r.false_alarm_rate <= results.targets.false_alarm_rate}
  />
);

function Code({ children }: { children: string }) {
  return <code className="font-mono text-[0.92em]">{children}</code>;
}

export default function ResultsPage() {
  const { hybrid } = results;
  const rows = [
    ...MODES.map((mode) => ({ name: mode, detail: WHAT_IT_DOES[mode], row: result(mode) })),
    { name: "hybrid, Opus 5.6", detail: `Secondary run with ${OPUS}.`, row: opusResult() },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Four ways to inspect the same boards">
        PatchCore, an anomaly detector trained only on good boards, against a vision-language model,
        and the two combined. {results.boards} boards, {results.defective} of them defective, across
        four product lines.
      </PageHeader>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Sheet
          title="Defects caught against false alarms"
          note="The green corner meets both of the client's targets."
        >
          <TradeoffChart
            targets={results.targets}
            points={rows.map(({ name, row }) => ({
              name,
              recall: row.recall,
              falseAlarms: row.false_alarm_rate,
            }))}
          />
        </Sheet>
        <Sheet title="What we concluded">
          <div className="space-y-3">
            <p>
              <strong className="font-semibold">No mode met both targets.</strong> The client asked
              for at least {formatPercent(results.targets.recall, 0)} recall with at most{" "}
              {formatPercent(results.targets.false_alarm_rate, 0)} false alarms.
            </p>
            <p>
              <Code>vlm_fewshot</Code> missed {results.defective - caught(result("vlm_fewshot"))}{" "}
              defect of {results.defective}. <Code>hybrid</Code> missed {hybrid.missed}. For this
              client an escaped defect costs much more than a second look, so{" "}
              <Code>vlm_fewshot</Code> is the default.
            </p>
            <p>
              Its price is workload. If 1% of boards arrive defective (assumed), operators would
              look at about {formatPercent(workload(result("vlm_fewshot"), 0.01), 0)} of all boards,
              instead of every one.
            </p>
          </div>
        </Sheet>
      </div>

      <Sheet
        title="Results by mode"
        note={`All with ${MODEL} except where noted. ✓ marks a target that is met.`}
      >
        <TableScroll label="Results by mode">
          <table className={`${tableClass} min-w-[48rem]`}>
            <thead>
              <tr>
                <th scope="col">Mode</th>
                <th scope="col">Recall</th>
                <th scope="col">95% interval</th>
                <th scope="col">False alarms</th>
                <th scope="col">Right defect type</th>
                <th scope="col">Good boards sent to review</th>
                <th scope="col">Boards sent to the VLM</th>
                <th scope="col">Cost per board</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ name, detail, row }) => (
                <tr key={name}>
                  <th scope="row" className="min-w-40 whitespace-normal! sm:min-w-52">
                    <span className="font-mono">{name}</span>
                    <span className="block font-normal text-ink-2">{detail}</span>
                  </th>
                  <td>{recall(row)}</td>
                  <td className="whitespace-nowrap">
                    {formatPercent(row.recall_low, 0)} to {formatPercent(row.recall_high, 0)}
                  </td>
                  <td>{falseAlarms(row)}</td>
                  <td>{formatPercent(row.type_match_rate)}</td>
                  <td>{formatPercent(row.review_rate_good)}</td>
                  <td>{formatPercent(row.vlm_call_rate, 0)}</td>
                  <td>{formatCost(row.cost_per_board_usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Sheet>

      <Sheet
        title="Results by product line"
        note="Recall, then false alarms. With 70 defective boards per line, one missed defect moves recall by 1.4 points."
      >
        <TableScroll label="Results by product line">
          <table className={tableClass}>
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>
                  Mode
                </th>
                {LINES.map((line) => (
                  <th key={line} scope="colgroup" colSpan={2} className="border-l text-center!">
                    {lineName(line)}
                  </th>
                ))}
              </tr>
              <tr>
                {LINES.flatMap((line) => [
                  <th key={`${line}-recall`} scope="col" className="border-l text-right!">
                    Recall
                  </th>,
                  <th key={`${line}-false`} scope="col">
                    False alarms
                  </th>,
                ])}
              </tr>
            </thead>
            <tbody>
              {[
                ...MODES.map((mode) => ({
                  name: mode as string,
                  get: (line: string) => result(mode, line),
                })),
                { name: "hybrid, Opus 5.6", get: opusResult },
              ].map(({ name, get }) => (
                <tr key={name}>
                  <th scope="row" className="font-mono">
                    {name}
                  </th>
                  {LINES.flatMap((line) => [
                    <td key={`${line}-recall`} className="border-l whitespace-nowrap">
                      {recall(get(line))}
                    </td>,
                    <td key={`${line}-false`} className="whitespace-nowrap">
                      {falseAlarms(get(line))}
                    </td>,
                  ])}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Sheet>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
        <Sheet
          title="Why the hybrid missed more defects"
          note={`${hybrid.missed} of ${hybrid.defects} defective boards got through.`}
        >
          <div
            role="img"
            aria-label={`${hybrid.missed_by_patchcore} missed by PatchCore, ${hybrid.missed_by_vlm} rejected by the VLM`}
            className="flex h-7 gap-0.5 text-sm font-medium"
          >
            <span
              className="flex items-center rounded-sm bg-[#1757ac] px-2 text-white"
              style={{ flex: hybrid.missed_by_patchcore }}
            >
              {hybrid.missed_by_patchcore}
            </span>
            <span
              className="flex items-center rounded-sm bg-[#84b9f3] px-2 text-[#0b0b0b]"
              style={{ flex: hybrid.missed_by_vlm }}
            >
              {hybrid.missed_by_vlm}
            </span>
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-5 text-sm">
            <li className="flex items-center gap-2">
              <span className="size-3 rounded-sm bg-[#1757ac]" aria-hidden="true" /> Passed by
              PatchCore
            </li>
            <li className="flex items-center gap-2">
              <span className="size-3 rounded-sm bg-[#84b9f3]" aria-hidden="true" /> Rejected by the
              VLM
            </li>
          </ul>
          <div className="mt-4 space-y-3">
            <p>
              <strong className="font-semibold">The first filter sets the ceiling.</strong>{" "}
              PatchCore passed {hybrid.missed_by_patchcore} defective boards, and the VLM never saw
              them. It cannot recover a board it does not get.
            </p>
            <p>
              <strong className="font-semibold">The threshold did not carry over.</strong> It caught
              every defect in calibration, with 30 defective boards per line, and{" "}
              {formatPercent(result("patchcore_only").recall)} on new boards. On PCB2 it caught{" "}
              {formatPercent(result("patchcore_only", "pcb2").recall)}.
            </p>
            <p>
              <strong className="font-semibold">The filter itself worked.</strong> The VLM removed{" "}
              {hybrid.false_alarms_removed_by_vlm} of PatchCore&apos;s{" "}
              {hybrid.patchcore_false_alarms} false alarms. The hybrid suits a line where review
              time is the bottleneck, and it can be turned on per line.
            </p>
          </div>
        </Sheet>

        <Sheet
          title="How much the threshold matters"
          note="Recall when PatchCore's threshold aims for a lower recall in calibration."
        >
          <LineChart
            title="Recall by calibration target"
            labelTitle="Calibration target"
            axisTitle="Recall target used in calibration"
            labels={SETTINGS.slice(0, 4).map(([name, label]) => (name === "main" ? "98%" : label))}
            range={{ min: 0.75, ticks: [0.75, 0.8, 0.85, 0.9, 0.95, 1] }}
            format="percent"
            series={[
              {
                name: "patchcore_only",
                color: "var(--color-series-1)",
                values: SETTINGS.slice(0, 4).map(
                  ([name]) => setting(name, "patchcore_only").recall,
                ),
              },
              {
                name: "hybrid",
                color: "var(--color-series-2)",
                values: SETTINGS.slice(0, 4).map(([name]) => setting(name, "hybrid").recall),
              },
            ]}
          />
        </Sheet>
      </div>

      <Sheet
        title="The hybrid at each threshold"
        note="For reading only: no threshold was chosen with these numbers."
      >
        <TableScroll label="Hybrid at each threshold">
          <table className={tableClass}>
            <thead>
              <tr>
                <th scope="col">Calibration target</th>
                <th scope="col">Recall</th>
                <th scope="col">False alarms</th>
                <th scope="col">Sent to the VLM</th>
                <th scope="col">Cost per board</th>
              </tr>
            </thead>
            <tbody>
              {SETTINGS.map(([name, label]) => {
                const row = setting(name, "hybrid");
                return (
                  <tr key={name}>
                    <th scope="row">{label}</th>
                    <td>{formatPercent(row.recall)}</td>
                    <td>{formatPercent(row.false_alarm_rate)}</td>
                    <td>{formatPercent(row.vlm_call_rate, 0)}</td>
                    <td>{formatCost(row.cost_per_board_usd)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
        <p className="mt-3 text-sm text-ink-2">
          Aiming for a lower recall saves VLM calls and loses defects at every step.
        </p>
      </Sheet>

      <Sheet title="How it was measured">
        <div className="grid gap-x-10 gap-y-5 md:grid-cols-2">
          {[
            [
              "Calibration and evaluation never mix",
              "30% of the test photos were set aside to choose thresholds, prompts and the model. The numbers here come only from the other 70%.",
            ],
            [
              "One run",
              "The configurations were declared before the evaluation, and it ran once. Nothing was adjusted afterwards.",
            ],
            [
              "Same boards for every mode",
              "All modes saw the same photos. The threshold table reuses the same model replies.",
            ],
            [
              "What the numbers cannot say",
              "Half of these boards are defective, unlike on a real line, and VisA is a clean lab dataset. The results can choose a strategy and justify a pilot. They cannot prove an escape rate in parts per million.",
            ],
          ].map(([title, text]) => (
            <div key={title}>
              <h3 className="font-medium">{title}</h3>
              <p className="mt-0.5 text-ink-2">{text}</p>
            </div>
          ))}
        </div>
        <p className="mt-6 flex flex-wrap gap-x-6 gap-y-2 border-t pt-4">
          <ExternalLink href={DECISIONS_URL}>Decision log (decisions.md)</ExternalLink>
          <ExternalLink href={REPO_URL}>Code and evaluation runner</ExternalLink>
          <ExternalLink href={MODELS_URL}>PatchCore models</ExternalLink>
        </p>
      </Sheet>
    </div>
  );
}
