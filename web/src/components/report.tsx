"use client";

import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import type { Inspection } from "@/lib/api/types";
import { errorText } from "@/lib/errors";
import {
  capitalize,
  formatCost,
  formatCount,
  formatDateTime,
  formatPercent,
  formatSeconds,
  MODEL_NAMES,
  severityName,
  typeName,
} from "@/lib/format";
import { usePreferences } from "@/lib/preferences";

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

/** Only in Spanish: why the model's own text is not translated. See docs/decisions.md #39. */
export function ReportLanguageNote({ className = "" }: { className?: string }) {
  const { lang } = usePreferences();
  if (lang === "en") return null;
  return (
    <p className={`text-sm text-ink-2 ${className}`}>
      El modelo escribe sus reportes en inglés: así se evaluó y sus instrucciones no se cambian.
    </p>
  );
}

/** What the system said about the board. It is never edited: an operator's decision goes beside it. */
export function Report({ inspection: i }: { inspection: Inspection }) {
  const { t } = usePreferences();
  const failed = i.status === "failed";

  return (
    <section
      aria-label={t("System report", "Reporte del sistema")}
      className="overflow-hidden rounded-md border bg-sheet"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
        <h2 className="font-semibold">{t("System report", "Reporte del sistema")}</h2>
        <VerdictBadge verdict={i.verdict} size="lg" />
      </div>
      <p className="border-t px-4 py-3.5">
        {failed ? (
          `${t("The system gave no result, so a person has to look at this board.", "El sistema no dio resultado, así que una persona tiene que ver esta placa.")} ${errorText(i.error ?? "", t)}`
        ) : (
          <span lang="en">{i.description}</span>
        )}
      </p>
      {!failed && <ReportLanguageNote className="px-4 pb-3.5" />}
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
              <span lang="en">{i.location ?? "–"}</span>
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
          <Field label={t("Cost", "Costo")} mono>
            {formatCost(i.cost_usd)}
          </Field>
          <Field label={t("Time to verdict", "Tiempo hasta el veredicto")} mono>
            {formatSeconds(i.latency_ms)}
          </Field>
          <Field label={t("Model", "Modelo")}>
            {i.vlm_called
              ? (MODEL_NAMES[i.vlm_model] ?? i.vlm_model)
              : t("Claude was not needed", "No hizo falta Claude")}
          </Field>
          <Field label="Tokens" mono>
            {formatCount(tokens)}
          </Field>
          <Field label={t("Confidence (not calibrated)", "Confianza (sin calibrar)")} mono>
            {formatPercent(i.vlm_confidence, 0)}
          </Field>
          <Field label={t("PatchCore score", "Puntuación de PatchCore")} mono>
            {i.anomaly_score == null
              ? "–"
              : i.mode === "hybrid"
                ? `${i.anomaly_score.toFixed(3)} (${t("limit", "límite")} ${i.anomaly_threshold})`
                : i.anomaly_score.toFixed(3)}
          </Field>
          <Field label={t("Severity", "Severidad")}>
            {i.severity ? capitalize(severityName(i.severity, t)) : "–"}
          </Field>
          <Field label={t("Mode", "Modo")} mono>
            {i.mode}
          </Field>
          <Field label={t("Inspected", "Inspeccionada")} wide>
            {formatDateTime(i.created_at, lang)}
          </Field>
        </FieldGrid>
      </div>
    </details>
  );
}
