import Link from "next/link";

import { SampleInspection } from "@/components/sample-inspection";
import { TradeoffChart } from "@/components/tradeoff-chart";
import { buttonClass, ExternalLink, Sheet } from "@/components/ui";
import { formatCost, formatPercent } from "@/lib/format";
import { BRIEF_URL, DECISIONS_URL, MODELS_URL, REPO_URL } from "@/lib/links";
import { caught, MODES, result, results } from "@/lib/results";

const STEPS = [
  ["Photo", "The station sends one photo per board, alone or as part of a batch."],
  [
    "System report",
    "Claude compares it with photos of good boards and reports type, location and severity.",
  ],
  [
    "Operator decision",
    "Anything that is not OK goes to a person, with a heatmap that shows where to look.",
  ],
  ["Record", "The decision is final. It feeds the metrics and stays as a label for later tuning."],
];

export default function OverviewPage() {
  const chosen = result("vlm_fewshot");
  const headline = [
    {
      value: formatPercent(chosen.recall),
      label: "of defects caught",
      note: `${caught(chosen)} of ${results.defective} defective boards. Target: at least ${formatPercent(results.targets.recall, 0)}.`,
    },
    {
      value: formatPercent(chosen.false_alarm_rate),
      label: "of good boards flagged",
      note: `Misses the target of ${formatPercent(results.targets.false_alarm_rate, 0)}. Each one costs a second look, not a scrapped board.`,
    },
    {
      value: formatCost(chosen.cost_per_board_usd),
      label: "per board",
      note: "Model cost at list prices, with the reference photos cached.",
    },
  ];

  return (
    <div className="space-y-10">
      <div className="grid grid-cols-1 items-start gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        <div>
          <h1 className="text-3xl leading-[1.15] font-semibold sm:text-[2.5rem]">
            Fewer boards to inspect by eye, without letting more defects escape
          </h1>
          <p className="mt-4 max-w-xl text-lg text-ink-2">
            Today an operator looks at every circuit board. This system looks first, explains what
            it finds, and sends only the boards it flags to a person.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/inspect" className={buttonClass("primary")}>
              Try the demo
            </Link>
            <Link href="/results" className={buttonClass("secondary")}>
              See the evaluation
            </Link>
          </div>

          <dl className="mt-8 grid gap-px overflow-hidden rounded-md border bg-rule sm:grid-cols-2">
            {[
              [
                "Client (fictional)",
                "Tier 1 supplier of control boards for cars and medical devices",
              ],
              ["Plant", "Guadalajara, Mexico"],
              ["Scope", "Four product lines, PCB1 to PCB4"],
              ["What is at stake", "An escaped defect can mean a recall or a safety risk"],
            ].map(([term, text]) => (
              <div key={term} className="bg-sheet px-4 py-3">
                <dt className="text-sm text-ink-2">{term}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </div>
        <SampleInspection />
      </div>

      <section aria-labelledby="evidence">
        <h2 id="evidence" className="text-xl font-semibold">
          What the evaluation showed
        </h2>
        <p className="mt-1 max-w-2xl text-ink-2">
          {results.boards} boards never used for tuning, run once. These are the numbers of the mode
          the app uses by default.
        </p>
        <dl className="mt-4 grid gap-px overflow-hidden rounded-md border bg-rule md:grid-cols-3">
          {headline.map(({ value, label, note }) => (
            <div key={label} className="flex flex-col bg-sheet p-5">
              <dt className="order-2 font-medium">{label}</dt>
              <dd className="order-1 text-4xl font-semibold">{value}</dd>
              <dd className="order-3 mt-1 text-sm text-ink-2">{note}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Sheet
          title="No mode reached both targets"
          note="Each point is one inspection mode on the same boards. The green corner meets both targets."
        >
          <TradeoffChart
            targets={results.targets}
            points={MODES.map((mode) => {
              const row = result(mode);
              return { name: mode, recall: row.recall, falseAlarms: row.false_alarm_rate };
            })}
          />
          <p className="mt-4">
            <code className="font-mono text-sm">vlm_fewshot</code> misses the fewest defects, so it
            is the default, with an operator behind it.{" "}
            <Link href="/results" className="text-action underline underline-offset-2">
              Read the full comparison
            </Link>
          </p>
        </Sheet>

        <div className="space-y-6">
          <Sheet title="How a board moves through the system">
            <ol className="space-y-4">
              {STEPS.map(([title, text], i) => (
                <li key={title} className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3">
                  <span className="grid size-7 place-items-center rounded-full border border-rule-strong font-mono text-sm">
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="font-medium">{title}</h3>
                    <p className="text-sm text-ink-2">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Sheet>
          <Sheet title="Behind the project">
            <ul className="space-y-2">
              <li>
                <ExternalLink href={REPO_URL}>Source code on GitHub</ExternalLink>
              </li>
              <li>
                <ExternalLink href={MODELS_URL}>
                  Trained PatchCore models on Hugging Face
                </ExternalLink>
              </li>
              <li>
                <ExternalLink href={DECISIONS_URL}>
                  Decision log, with the numbers behind each choice
                </ExternalLink>
              </li>
              <li>
                <ExternalLink href={BRIEF_URL}>Client brief (fictional)</ExternalLink>
              </li>
            </ul>
          </Sheet>
        </div>
      </div>
    </div>
  );
}
