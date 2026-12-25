"use client";

import { CircleAlert, CircleCheck, CircleHelp } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import type { Inspection } from "@/lib/api/types";
import { errorText } from "@/lib/errors";
import { capitalize, formatPercent, typeName } from "@/lib/format";
import { type T, usePreferences } from "@/lib/preferences";
import { useReportText } from "@/lib/use-report-text";
import { caught, result, results } from "@/lib/results";
import { type Outcome, outcomeOf } from "@/lib/samples";

import { Help } from "./help";
import { VerdictBadge } from "./verdict";

const chosen = result("vlm_fewshot");

const outcomes = (t: T): Record<Exclude<Outcome, "none">, { label: string; note?: string }> => {
  const missed = results.defective - caught(chosen);
  const alarms = formatPercent(chosen.false_alarm_rate, 0);
  return {
    correct: { label: t("Correct", "Correcto") },
    wrong_type: {
      label: t(
        "Right to stop it, wrong defect named",
        "Hizo bien en detenerla, pero nombró otro defecto",
      ),
      note: t(
        "The board still goes to a person, who corrects it.",
        "La placa llega de todos modos a una persona, que lo corrige.",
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
      note: t("The AI asks a person to decide.", "La IA le pide a una persona que decida."),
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
        {t("What the board really has:", "Lo que la placa tiene en realidad:")}{" "}
        <strong className="font-semibold text-ink">
          {trueTypes.length > 0
            ? trueTypes.map((type) => typeName(type, t)).join(t(" and ", " y "))
            : t("nothing wrong", "nada malo")}
        </strong>
      </p>
      <p className={`mt-0.5 flex items-center gap-1.5 font-semibold ${color}`}>
        <Icon className="size-5" aria-hidden="true" />
        <span>{label}</span>
        {outcome === "false_alarm" && <Help term="falseAlarm" className="-ml-1" />}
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
  const { t } = usePreferences();
  const { read, note } = useReportText([i]);
  const { description, lang } = read(i);
  return (
    <section aria-label={title} className="overflow-hidden rounded-md border bg-sheet">
      <div className="px-4 py-3.5">
        <h2 className="text-sm text-ink-2">{title}</h2>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          <VerdictBadge verdict={i.verdict} size="lg" />
          {i.verdict === "uncertain" && <Help term="uncertain" className="-ml-2" />}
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
            <span lang={lang}>{description}</span>
          )}
        </p>
        {note && i.status !== "failed" && <p className="mt-2 text-sm text-ink-2">{note}</p>}
      </div>
      {trueTypes && <RealLabel trueTypes={trueTypes} inspection={i} />}
      <p className="border-t px-4 py-3 text-sm text-ink-2">
        {t(
          "On a real production line, boards marked as defective or uncertain go to an operator's review queue.",
          "En una línea de producción real, las placas marcadas con defecto o como dudosas van a la cola de revisión de un operador.",
        )}{" "}
        <Link href="/operations" className="text-action underline underline-offset-2">
          {t("See Operations", "Ver Operación")}
        </Link>
      </p>
      {children}
    </section>
  );
}
