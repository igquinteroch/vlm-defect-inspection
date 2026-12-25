"use client";

import { CircleAlert, CircleCheck, CircleHelp } from "lucide-react";
import type { ReactNode } from "react";

import type { Inspection } from "@/lib/api/types";
import { errorText } from "@/lib/errors";
import { capitalize, formatPercent, typeName } from "@/lib/format";
import { type T, usePreferences } from "@/lib/preferences";
import { caught, result, results } from "@/lib/results";
import { type Outcome, outcomeOf } from "@/lib/samples";

import { ReportLanguageNote } from "./report";
import { VerdictBadge } from "./verdict";

const chosen = result("vlm_fewshot");

const outcomes = (t: T): Record<Exclude<Outcome, "none">, { label: string; note?: string }> => {
  const missed = results.defective - caught(chosen);
  const alarms = formatPercent(chosen.false_alarm_rate, 0);
  return {
    correct: { label: t("Correct", "Correcto") },
    wrong_type: {
      label: t("Right to flag it, wrong type", "Hizo bien en marcarla, pero erró el tipo"),
      note: t(
        "The board still goes to a person, who corrects the type.",
        "La placa llega de todos modos a una persona, que corrige el tipo.",
      ),
    },
    false_alarm: {
      label: t("False alarm", "Falsa alarma"),
      note: t(
        `It happens with ${alarms} of good boards. A person looks again and passes them.`,
        `Pasa con el ${alarms} de las placas buenas. Una persona las vuelve a ver y las aprueba.`,
      ),
    },
    missed: {
      label: t("Missed defect", "Defecto no detectado"),
      note: t(
        `The most serious mistake. In the evaluation it happened with ${missed} of ${results.defective} defective boards.`,
        `El error más grave. En la evaluación pasó con ${missed} de ${results.defective} placas defectuosas.`,
      ),
    },
    undecided: {
      label: t("Not sure", "Con dudas"),
      note: t(
        "The system asks a person to decide.",
        "El sistema le pide a una persona que decida.",
      ),
    },
  };
};

/** What the dataset says about the board, and whether the system agreed. */
function RealLabel({ trueTypes, inspection }: { trueTypes: string[]; inspection: Inspection }) {
  const { t } = usePreferences();
  const outcome = outcomeOf(trueTypes, inspection);
  if (outcome === "none") return null;
  const { label, note } = outcomes(t)[outcome];
  const [Icon, color] =
    outcome === "correct"
      ? [CircleCheck, "text-ok"]
      : outcome === "undecided"
        ? [CircleHelp, "text-uncertain"]
        : [CircleAlert, "text-defect"];
  return (
    <div className="border-t bg-well px-4 py-3">
      <p className="text-sm text-ink-2">
        {t("Real label:", "Etiqueta real:")}{" "}
        <strong className="font-semibold text-ink">
          {trueTypes.length > 0
            ? trueTypes.map((type) => typeName(type, t)).join(t(" and ", " y "))
            : t("good board", "placa buena")}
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
  languageNote = false,
  children,
}: {
  title: string;
  /** On one card per result is enough. */
  languageNote?: boolean;
  inspection: Inspection;
  trueTypes?: string[];
  children?: ReactNode;
}) {
  const { t } = usePreferences();
  return (
    <section aria-label={title} className="overflow-hidden rounded-md border bg-sheet">
      <div className="px-4 py-3.5">
        <h2 className="text-sm text-ink-2">{title}</h2>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          <VerdictBadge verdict={i.verdict} size="lg" />
          {i.verdict === "defect" && (
            <span className="text-lg font-semibold">
              {capitalize(typeName(i.defect_type ?? "other", t))}
            </span>
          )}
        </p>
        <p className="mt-2.5">
          {i.status === "failed" ? (
            `${t("There is no result, so a person has to look at this board.", "No hay resultado, así que una persona tiene que ver esta placa.")} ${errorText(i.error ?? "", t)}`
          ) : (
            <span lang="en">{i.description}</span>
          )}
        </p>
        {languageNote && i.status !== "failed" && <ReportLanguageNote className="mt-2" />}
      </div>
      {trueTypes && <RealLabel trueTypes={trueTypes} inspection={i} />}
      {children}
    </section>
  );
}
