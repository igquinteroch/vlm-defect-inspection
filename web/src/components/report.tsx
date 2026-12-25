import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import type { Inspection } from "@/lib/api/types";
import {
  capitalize,
  formatCost,
  formatCount,
  formatDateTime,
  formatPercent,
  formatSeconds,
  MODEL_NAMES,
} from "@/lib/format";

import { VerdictBadge } from "./verdict";

export function Field({
  label,
  children,
  mono = false,
  wide = false,
}: {
  label: string;
  children: ReactNode;
  mono?: boolean;
  wide?: boolean;
}) {
  return (
    <div className={`min-w-0 bg-sheet px-4 py-2.5 ${wide ? "col-span-2" : ""}`}>
      <dt className="text-sm text-ink-2">{label}</dt>
      <dd className={`break-words ${mono ? "font-mono text-sm" : ""}`}>{children}</dd>
    </div>
  );
}

/** Cells with shared rules, like the title block of a drawing. */
export function FieldGrid({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-px bg-rule">{children}</dl>;
}

/** What the system said about the board. It is never edited: an operator's decision goes beside it. */
export function Report({ inspection: i }: { inspection: Inspection }) {
  const failed = i.status === "failed";

  return (
    <section aria-label="System report" className="overflow-hidden rounded-md border bg-sheet">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
        <h2 className="font-semibold">System report</h2>
        <VerdictBadge verdict={i.verdict} size="lg" />
      </div>
      <p className="border-t px-4 py-3.5">
        {failed
          ? `The system gave no result, so a person has to look at this board. ${i.error ?? ""}`
          : i.description}
      </p>
      {i.verdict === "defect" && (
        <div className="border-t">
          <FieldGrid>
            <Field label="Defect type">{capitalize(i.defect_type ?? "other")}</Field>
            <Field label="Severity">{i.severity ? capitalize(i.severity) : "–"}</Field>
            <Field label="Location" wide>
              {i.location ?? "–"}
            </Field>
          </FieldGrid>
        </div>
      )}
    </section>
  );
}

/** How the report was made: cost, time, model and score. Folded: it is not needed to decide. */
export function TechnicalDetails({ inspection: i }: { inspection: Inspection }) {
  const { usage } = i;
  const tokens =
    usage.input_tokens + usage.output_tokens + usage.cache_read_tokens + usage.cache_write_tokens;

  return (
    <details className="group rounded-md border bg-sheet">
      <summary className="flex min-h-11 list-none items-center gap-2 px-4 py-2 text-sm font-medium hover:bg-well [&::-webkit-details-marker]:hidden">
        <ChevronRight
          className="size-4 shrink-0 text-ink-2 transition-transform group-open:rotate-90"
          aria-hidden="true"
        />
        Technical details
      </summary>
      <div className="border-t">
        <FieldGrid>
          <Field label="Cost" mono>
            {formatCost(i.cost_usd)}
          </Field>
          <Field label="Time to verdict" mono>
            {formatSeconds(i.latency_ms)}
          </Field>
          <Field label="Model">
            {i.vlm_called ? (MODEL_NAMES[i.vlm_model] ?? i.vlm_model) : "Claude was not needed"}
          </Field>
          <Field label="Tokens" mono>
            {formatCount(tokens)}
          </Field>
          <Field label="Confidence (not calibrated)" mono>
            {formatPercent(i.vlm_confidence, 0)}
          </Field>
          <Field label="PatchCore score" mono>
            {i.anomaly_score == null
              ? "–"
              : i.mode === "hybrid"
                ? `${i.anomaly_score.toFixed(3)} (limit ${i.anomaly_threshold})`
                : i.anomaly_score.toFixed(3)}
          </Field>
          <Field label="Severity">{i.severity ? capitalize(i.severity) : "–"}</Field>
          <Field label="Mode" mono>
            {i.mode}
          </Field>
          <Field label="Inspected" wide>
            {formatDateTime(i.created_at)}
          </Field>
        </FieldGrid>
      </div>
    </details>
  );
}
