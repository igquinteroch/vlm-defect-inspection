import { CircleAlert, CircleCheck, CircleHelp } from "lucide-react";
import type { ReactNode } from "react";

import type { Inspection } from "@/lib/api/types";
import { capitalize, formatPercent } from "@/lib/format";
import { caught, result, results } from "@/lib/results";
import { type Outcome, outcomeOf } from "@/lib/samples";

import { VerdictBadge } from "./verdict";

const chosen = result("vlm_fewshot");

const OUTCOMES: Record<Exclude<Outcome, "none">, { label: string; note?: string }> = {
  correct: { label: "Correct" },
  wrong_type: {
    label: "Right to flag it, wrong type",
    note: "The board still goes to a person, who corrects the type.",
  },
  false_alarm: {
    label: "False alarm",
    note: `It happens with ${formatPercent(chosen.false_alarm_rate, 0)} of good boards. A person looks again and passes them.`,
  },
  missed: {
    label: "Missed defect",
    note: `The most serious mistake. In the evaluation it happened with ${results.defective - caught(chosen)} of ${results.defective} defective boards.`,
  },
  undecided: { label: "Not sure", note: "The system asks a person to decide." },
};

/** What the dataset says about the board, and whether the system agreed. */
function RealLabel({ trueTypes, inspection }: { trueTypes: string[]; inspection: Inspection }) {
  const outcome = outcomeOf(trueTypes, inspection);
  if (outcome === "none") return null;
  const { label, note } = OUTCOMES[outcome];
  const [Icon, color] =
    outcome === "correct"
      ? [CircleCheck, "text-ok"]
      : outcome === "undecided"
        ? [CircleHelp, "text-uncertain"]
        : [CircleAlert, "text-defect"];
  return (
    <div className="border-t bg-well px-4 py-3">
      <p className="text-sm text-ink-2">
        Real label:{" "}
        <strong className="font-semibold text-ink">
          {trueTypes.length > 0 ? trueTypes.join(" and ") : "good board"}
        </strong>
      </p>
      <p className={`mt-0.5 flex items-center gap-1.5 font-semibold ${color}`}>
        <Icon className="size-5" aria-hidden="true" />
        {label}
      </p>
      {note && <p className="mt-0.5 text-sm text-ink-2">{note}</p>}
    </div>
  );
}

/** One verdict in plain words. Everything else about it is in the technical details. */
export function ResultCard({
  title,
  inspection: i,
  trueTypes,
  children,
}: {
  title: string;
  inspection: Inspection;
  trueTypes?: string[];
  children?: ReactNode;
}) {
  return (
    <section aria-label={title} className="overflow-hidden rounded-md border bg-sheet">
      <div className="px-4 py-3.5">
        <h2 className="text-sm text-ink-2">{title}</h2>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          <VerdictBadge verdict={i.verdict} size="lg" />
          {i.verdict === "defect" && (
            <span className="text-lg font-semibold">{capitalize(i.defect_type ?? "other")}</span>
          )}
        </p>
        <p className="mt-2.5">
          {i.status === "failed"
            ? `There is no result, so a person has to look at this board. ${i.error ?? ""}`
            : i.description}
        </p>
      </div>
      {trueTypes && <RealLabel trueTypes={trueTypes} inspection={i} />}
      {children}
    </section>
  );
}
