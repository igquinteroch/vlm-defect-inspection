import type { Metadata } from "next";

import { LineChart } from "@/components/line-chart";
import { TradeoffChart } from "@/components/tradeoff-chart";
import { ExternalLink, Fold, PageHeader, Sheet, tableClass, TableScroll } from "@/components/ui";
import productLines from "@/demo/product-lines.json";
import {
  capitalize,
  formatCost,
  formatPercent,
  lineName,
  MODE_LABELS,
  MODEL_NAMES,
} from "@/lib/format";
import { BRIEF_URL, DECISIONS_URL, MODELS_URL, REPO_URL } from "@/lib/links";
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

export const metadata: Metadata = { title: "How it was evaluated" };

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

const CLIENT = [
  ["Client (fictional)", "Tier 1 supplier of control boards for cars and medical devices"],
  ["Plant", "Guadalajara, Mexico"],
  ["Today", "An operator looks at every board"],
  ["What is at stake", "An escaped defect can mean a recall or a safety risk"],
];

const STEPS = [
  ["Photo", "The station sends one photo per board, alone or as part of a batch."],
  ["System report", "Claude compares it with photos of good boards and reports the defect."],
  ["Operator decision", "Anything that is not OK goes to a person, with a heatmap as a guide."],
  ["Record", "The decision is final. It feeds the metrics and stays as a label for later tuning."],
];

export default function EvaluationPage() {
  const { hybrid } = results;
  const chosen = result("vlm_fewshot");
  const rows = [
    ...MODES.map((mode) => ({
      name: mode as string,
      label: MODE_LABELS[mode] ?? mode,
      detail: WHAT_IT_DOES[mode],
      row: result(mode),
    })),
    {
      name: "hybrid, Opus 5.6",
      label: "PatchCore, then Claude Opus",
      detail: `Secondary run with ${OPUS}.`,
      row: opusResult(),
    },
  ];
  const conclusions = [
    {
      value: `${caught(chosen)} of ${results.defective}`,
      title: "defects caught",
      text: "Claude with two example photos missed only one, the fewest of all. It is what this site uses.",
    },
    {
      value: formatPercent(chosen.false_alarm_rate, 0),
      title: "of good boards flagged by mistake",
      text: `More than the ${formatPercent(results.targets.false_alarm_rate, 0)} the client asked for. No option met both targets, so a person checks every flag.`,
    },
    {
      value: formatPercent(workload(chosen, 0.01), 0),
      title: "of boards still need a person",
      text: "Today it is all of them. This assumes that 1% of boards arrive defective.",
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="How it was evaluated">
        Four ways to inspect the same {results.boards} boards, {results.defective} of them
        defective. None was used to tune the system.
      </PageHeader>

      <div className="grid grid-cols-1 items-stretch gap-4 pb-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Sheet
          title="Defects caught against false alarms"
          note="The green corner meets both of the client's targets. Nothing reached it."
        >
          <TradeoffChart
            targets={results.targets}
            points={rows.map(({ label, row }) => ({
              name: label,
              recall: row.recall,
              falseAlarms: row.false_alarm_rate,
            }))}
          />
        </Sheet>
        <section aria-label="Conclusions" className="grid gap-px rounded-md border bg-rule">
          {conclusions.map(({ value, title, text }) => (
            <div key={title} className="bg-sheet px-5 py-4">
              <h2>
                <span className="block text-3xl font-semibold">{value}</span>
                <span className="font-medium">{title}</span>
              </h2>
              <p className="mt-1 text-ink-2">{text}</p>
            </div>
          ))}
        </section>
      </div>

      <Fold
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
              {rows.map(({ name, label, detail, row }) => (
                <tr key={name}>
                  <th scope="row" className="min-w-40 whitespace-normal! sm:min-w-52">
                    {label}
                    <span className="block font-mono text-xs font-normal">{name}</span>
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
      </Fold>

      <Fold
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
                  name: MODE_LABELS[mode] ?? mode,
                  get: (line: string) => result(mode, line),
                })),
                { name: "PatchCore, then Claude Opus", get: opusResult },
              ].map(({ name, get }) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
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
      </Fold>

      <Fold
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
            <strong className="font-semibold">The first filter sets the ceiling.</strong> PatchCore
            passed {hybrid.missed_by_patchcore} defective boards, and the VLM never saw them. It
            cannot recover a board it does not get.
          </p>
          <p>
            <strong className="font-semibold">The threshold did not carry over.</strong> It caught
            every defect in calibration, with 30 defective boards per line, and{" "}
            {formatPercent(result("patchcore_only").recall)} on new boards. On PCB2 it caught{" "}
            {formatPercent(result("patchcore_only", "pcb2").recall)}.
          </p>
          <p>
            <strong className="font-semibold">The filter itself worked.</strong> The VLM removed{" "}
            {hybrid.false_alarms_removed_by_vlm} of PatchCore&apos;s {hybrid.patchcore_false_alarms}{" "}
            false alarms. The hybrid suits a line where review time is the bottleneck, and it can be
            turned on per line.
          </p>
        </div>
      </Fold>

      <Fold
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
              values: SETTINGS.slice(0, 4).map(([name]) => setting(name, "patchcore_only").recall),
            },
            {
              name: "hybrid",
              color: "var(--color-series-2)",
              values: SETTINGS.slice(0, 4).map(([name]) => setting(name, "hybrid").recall),
            },
          ]}
        />
        <p className="mt-6 mb-2 text-sm text-ink-2">
          The hybrid at each threshold. For reading only: no threshold was chosen with these
          numbers.
        </p>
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
      </Fold>

      <Fold title="Configuration of each line" note="Mode, threshold and defect catalog">
        <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
          {productLines.map((line) => (
            <section key={line.id}>
              <h3 className="font-semibold">{lineName(line.id)}</h3>
              <p className="text-sm text-ink-2">
                {MODE_LABELS[line.mode]} (<Code>{line.mode}</Code>), PatchCore threshold{" "}
                {line.anomaly_threshold}
              </p>
              <div className="mt-2 flex gap-2">
                {line.references.map((reference, i) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={reference.id}
                    src={reference.url}
                    alt={`${lineName(line.id)} reference ${i + 1}`}
                    loading="lazy"
                    className="aspect-[4/3] w-28 rounded-sm border object-cover"
                  />
                ))}
              </div>
              <dl className="mt-2 space-y-1 text-sm">
                {line.defect_types.map((type) => (
                  <div key={type.id}>
                    <dt className="inline font-medium">{capitalize(type.id)}: </dt>
                    <dd className="inline text-ink-2">{type.description}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </Fold>

      <Fold title="The client and the workflow" note="A fictional case that set the targets">
        <dl className="grid gap-x-10 gap-y-3 md:grid-cols-2">
          {CLIENT.map(([term, text]) => (
            <div key={term}>
              <dt className="text-sm text-ink-2">{term}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
        <ol className="mt-5 grid gap-x-10 gap-y-3 border-t pt-4 md:grid-cols-2">
          {STEPS.map(([title, text], i) => (
            <li key={title}>
              <span className="font-medium">
                {i + 1}. {title}
              </span>
              <span className="block text-ink-2">{text}</span>
            </li>
          ))}
        </ol>
        <p className="mt-4">
          <ExternalLink href={BRIEF_URL}>Client brief</ExternalLink>
        </p>
      </Fold>

      <Fold title="How it was measured">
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
      </Fold>
      <p className="flex flex-wrap gap-x-6 gap-y-2 pt-4">
        <ExternalLink href={DECISIONS_URL}>Decision log (decisions.md)</ExternalLink>
        <ExternalLink href={REPO_URL}>Code and evaluation runner</ExternalLink>
        <ExternalLink href={MODELS_URL}>PatchCore models</ExternalLink>
      </p>
    </div>
  );
}
