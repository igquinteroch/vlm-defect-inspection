"use client";

import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import type { Inspection } from "@/lib/api/types";
import type { Term } from "@/lib/glossary";
import { errorText } from "@/lib/errors";
import {
  capitalize,
  formatCost,
  formatCount,
  formatDateTime,
  formatPercent,
  formatSeconds,
  modeLabel,
  MODEL_NAMES,
  severityName,
  typeName,
} from "@/lib/format";
import { usePreferences } from "@/lib/preferences";
import { useReportText } from "@/lib/use-report-text";

import { Help } from "./help";
import { VerdictBadge } from "./verdict";

export function Field({
  label,
  help,
  children,
  mono = false,
  wide = false,
}: {
  label: string;
  help?: Term;
  children: ReactNode;
  mono?: boolean;
  wide?: boolean;
}) {
  return (
    <div className={`min-w-0 bg-sheet px-4 py-2.5 ${wide ? "col-span-2" : ""}`}>
      <dt className="text-sm text-ink-2">
        {label}
        {help && <Help term={help} className="ml-0.5" />}
      </dt>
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
  const { t } = usePreferences();
  const failed = i.status === "failed";
  const { read, note } = useReportText([i]);
  const { description, location, lang } = read(i);

  return (
    <section
      aria-label={t("What the AI says", "Lo que dice la IA")}
      className="overflow-hidden rounded-md border bg-sheet"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
        <h2 className="font-semibold">{t("What the AI says", "Lo que dice la IA")}</h2>
        <span className="flex items-center gap-1">
          <VerdictBadge verdict={i.verdict} size="lg" />
          {i.verdict === "uncertain" && <Help term="uncertain" />}
        </span>
      </div>
      <p className="border-t px-4 py-3.5">
        {failed ? (
          `${t("There is no result, so a person has to look at this board.", "No hay resultado, así que una persona tiene que ver esta placa.")} ${errorText(i.error ?? "", t)}`
        ) : (
          <span lang={lang}>{description}</span>
        )}
      </p>
      {!failed && note && <p className="px-4 pb-3.5 text-sm text-ink-2">{note}</p>}
      {i.verdict === "defect" && (
        <div className="border-t">
          <FieldGrid>
            <Field label={t("Defect type", "Tipo de defecto")}>
              {capitalize(typeName(i.defect_type ?? "other", t))}
            </Field>
            <Field label={t("Severity", "Severidad")}>
              {i.severity ? capitalize(severityName(i.severity, t)) : "–"}
            </Field>
            <Field label={t("Location", "Ubicación")} wide>
              <span lang={lang}>{location ?? "–"}</span>
            </Field>
          </FieldGrid>
        </div>
      )}
    </section>
  );
}

/** How the report was made: cost, time, model and score. Folded: it is not needed to decide. */
export function TechnicalDetails({ inspection: i }: { inspection: Inspection }) {
  const { t, lang } = usePreferences();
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
        {t("Technical details", "Detalles técnicos")}
      </summary>
      <div className="border-t">
        <FieldGrid>
          <Field label={t("Cost of this board", "Costo de esta placa")} help="cost" mono>
            {formatCost(i.cost_usd)}
          </Field>
          <Field label={t("Time to verdict", "Tiempo hasta el veredicto")} mono>
            {formatSeconds(i.latency_ms)}
          </Field>
          <Field label={t("AI model", "Modelo de IA")}>
            {i.vlm_called
              ? (MODEL_NAMES[i.vlm_model] ?? i.vlm_model)
              : t("The AI was not needed", "No hizo falta la IA")}
          </Field>
          <Field label={t("Data processed (tokens)", "Datos procesados (tokens)")} mono>
            {formatCount(tokens)}
          </Field>
          <Field label={t("How sure the AI says it is", "Qué tan segura dice estar la IA")} mono>
            {formatPercent(i.vlm_confidence, 0)}
          </Field>
          <Field
            label={t(
              "Difference from good boards (PatchCore)",
              "Diferencia con placas buenas (PatchCore)",
            )}
            help="patchcore"
            mono
          >
            {i.anomaly_score == null
              ? "–"
              : i.mode === "hybrid"
                ? `${i.anomaly_score.toFixed(3)} (${t("limit", "límite")} ${i.anomaly_threshold})`
                : i.anomaly_score.toFixed(3)}
          </Field>
          <Field label={t("Severity", "Severidad")}>
            {i.severity ? capitalize(severityName(i.severity, t)) : "–"}
          </Field>
          <Field label={t("How it was inspected", "Cómo se inspeccionó")}>
            {modeLabel(i.mode, t)}
          </Field>
          <Field label={t("Inspected", "Inspeccionada")} wide>
            {formatDateTime(i.created_at, lang)}
          </Field>
        </FieldGrid>
      </div>
    </details>
  );
}
