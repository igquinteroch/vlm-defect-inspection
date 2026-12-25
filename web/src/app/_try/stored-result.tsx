"use client";

import { ChevronRight, CircleCheck, CircleHelp } from "lucide-react";

import { VerdictBadge, verdictName } from "@/components/verdict";
import type { Inspection } from "@/lib/api/types";
import { capitalize, typeName } from "@/lib/format";
import { type T, usePreferences } from "@/lib/preferences";
import { useReportText } from "@/lib/use-report-text";

function comparison(live: Inspection, stored: Inspection, t: T): string {
  if (live.verdict !== stored.verdict) {
    const said = verdictName(stored.verdict, t);
    return t(
      `Different from the stored evaluation result, which said “${said}”`,
      `Distinto del resultado guardado de la evaluación, que decía “${said}”`,
    );
  }
  if (live.defect_type !== stored.defect_type) {
    const type = typeName(stored.defect_type ?? "other", t);
    return t(
      `Same verdict as the stored evaluation result, which named another defect: ${type}`,
      `Mismo veredicto que el resultado guardado de la evaluación, que nombró otro defecto: ${type}`,
    );
  }
  return t(
    "Same verdict as the stored evaluation result",
    "Mismo veredicto que el resultado guardado de la evaluación",
  );
}

/** One line under a live result: the AI does not always answer the same (docs/decisions.md #16). */
export function StoredResult({ live, stored }: { live: Inspection; stored: Inspection }) {
  const { t } = usePreferences();
  const { read, note } = useReportText([stored]);
  const { description, lang } = read(stored);
  const same = live.verdict === stored.verdict && live.defect_type === stored.defect_type;
  const Icon = same ? CircleCheck : CircleHelp;
  return (
    <details className="group rounded-md border bg-sheet">
      <summary className="flex min-h-11 list-none items-center gap-2 px-4 py-2 text-sm hover:bg-well [&::-webkit-details-marker]:hidden">
        <ChevronRight
          className="size-4 shrink-0 text-ink-2 transition-transform group-open:rotate-90"
          aria-hidden="true"
        />
        <span className="flex-1 font-medium">{comparison(live, stored, t)}</span>
        <Icon
          className={`size-4.5 shrink-0 ${same ? "text-ok" : "text-uncertain"}`}
          aria-hidden="true"
        />
      </summary>
      <div className="border-t px-4 py-3 text-sm">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <VerdictBadge verdict={stored.verdict} />
          {stored.defect_type && (
            <span className="font-medium">{capitalize(typeName(stored.defect_type, t))}</span>
          )}
        </p>
        <p lang={lang} className="mt-2">
          {description}
        </p>
        {note && <p className="mt-2 text-ink-2">{note}</p>}
      </div>
    </details>
  );
}
