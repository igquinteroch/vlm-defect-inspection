"use client";

import type { ReactNode } from "react";

import { ApproachBars } from "@/components/approach-bars";
import { Help } from "@/components/help";
import { LineChart } from "@/components/line-chart";
import { TradeoffChart } from "@/components/tradeoff-chart";
import { ExternalLink, Fold, Sheet, tableClass, TableScroll } from "@/components/ui";
import productLines from "@/demo/product-lines.json";
import { catalogText } from "@/lib/catalog-es";
import {
  capitalize,
  formatCost,
  formatPercent,
  lineName,
  modeLabel,
  MODEL_NAMES,
  typeName,
} from "@/lib/format";
import { BRIEF_URL, DECISIONS_URL, MODELS_URL, REPO_URL } from "@/lib/links";
import { type T, usePreferences } from "@/lib/preferences";
import {
  caught,
  stoppedByMistake,
  stoppedPer100,
  LINES,
  missed,
  type Mode,
  MODES,
  opusResult,
  result,
  type ResultRow,
  results,
  workload,
} from "@/lib/results";

const whatItDoes = (t: T): Record<Mode, string> => ({
  patchcore_only: t(
    "Only measures how different the board looks. It cannot say what is wrong.",
    "Solo mide qué tan distinta se ve la placa. No sabe decir qué está mal.",
  ),
  vlm_only: t("The AI sees the photo and nothing else.", "La IA ve la foto y nada más."),
  vlm_fewshot: t(
    "The AI also sees two photos of good boards, to compare. This site works like this.",
    "La IA ve además dos fotos de placas buenas, para comparar. Así funciona este sitio.",
  ),
  hybrid: t(
    "PatchCore filters first. The AI sees only the boards that look different.",
    "PatchCore filtra primero. La IA solo ve las placas que se ven distintas.",
  ),
});

/** The order of the cards and of the bars. */
const APPROACHES = ["vlm_only", "vlm_fewshot", "patchcore_only", "hybrid"] as const;

/** Everyday names. The technical ones are in the ⓘ of each card and in the technical part. */
const approach = (t: T): Record<Mode, { name: string; text: string }> => ({
  vlm_only: {
    name: t("AI alone", "Solo la IA"),
    text: t(
      "The AI looks at the photo and says what is wrong.",
      "La IA mira la foto y dice qué está mal.",
    ),
  },
  vlm_fewshot: {
    name: t("AI with examples of good boards", "IA con ejemplos de placas buenas"),
    text: t(
      "The AI also sees two photos of good boards, to compare.",
      "La IA ve además dos fotos de placas buenas, para comparar.",
    ),
  },
  patchcore_only: {
    name: t("Anomaly detector alone", "Solo el detector de anomalías"),
    text: t(
      "A program that measures how different the board looks from good ones.",
      "Un programa que mide qué tan distinta se ve la placa de las buenas.",
    ),
  },
  hybrid: {
    name: t("Detector first, then AI", "Primero el detector, luego la IA"),
    text: t(
      "The AI only sees the boards that the detector finds suspicious.",
      "La IA solo ve las placas que al detector le parecen sospechosas.",
    ),
  },
});

const settings = (t: T): [string, string][] => [
  ["main", t("98% (used)", "98% (usado)")],
  ["recall_95%", "95%"],
  ["recall_90%", "90%"],
  ["recall_80%", "80%"],
  ["anomalib", t("Factory setting", "Valor de fábrica")],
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
  const { t } = usePreferences();
  return met ? (
    <strong className="font-semibold whitespace-nowrap text-ok">
      {value} <span aria-hidden="true">✓</span>
      <span className="sr-only">
        {t("meets the client's target", "cumple la meta del cliente")}
      </span>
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

const client = (t: T) => [
  [
    t("Client (fictional)", "Cliente (ficticio)"),
    t(
      "Makes the electronic boards that control cars and medical devices",
      "Fabrica las placas electrónicas que controlan autos y equipo médico",
    ),
  ],
  [t("Plant", "Planta"), t("Guadalajara, Mexico", "Guadalajara, México")],
  [t("Today", "Hoy"), t("An operator looks at every board", "Un operador mira cada placa")],
  [
    t("What is at stake", "Qué está en juego"),
    t(
      "A bad board that gets out can mean taking products back, or putting somebody at risk",
      "Una placa mala que sale puede obligar a retirar productos o poner a alguien en riesgo",
    ),
  ],
];

const steps = (t: T) => [
  [
    t("Photo", "Foto"),
    t("A camera takes one photo of each board.", "Una cámara toma una foto de cada placa."),
  ],
  [
    t("The AI's report", "Reporte de la IA"),
    t(
      "The AI compares it with photos of good boards and says what is wrong.",
      "La IA la compara con fotos de placas buenas y dice qué está mal.",
    ),
  ],
  [
    t("Operator decision", "Decisión del operador"),
    t(
      "Anything that is not OK goes to a person, with a heatmap as a guide.",
      "Todo lo que no está bien pasa a una persona, con un mapa de calor como guía.",
    ),
  ],
  [
    t("Record", "Registro"),
    t(
      "The decision is final. It counts in the dashboard and is kept to improve the system later.",
      "La decisión es definitiva. Cuenta en los indicadores y se guarda para mejorar el sistema después.",
    ),
  ],
];

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="text-xl font-semibold">{title}</h2>
      {note && <p className="text-ink-2">{note}</p>}
      <div className="mt-3 max-w-none">{children}</div>
    </section>
  );
}

/** One topic of the technical part, which is already folded: it has no fold of its own. */
function Part({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="text-lg font-semibold">{title}</h3>
      {note && <p className="max-w-3xl text-sm text-ink-2">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function EvaluationScreen() {
  const { t } = usePreferences();
  const { hybrid } = results;
  const chosen = result("vlm_fewshot");
  const rows = [
    ...MODES.map((mode) => ({
      name: mode as string,
      label: modeLabel(mode, t),
      detail: whatItDoes(t)[mode],
      row: result(mode),
    })),
    {
      name: "hybrid, Opus 5.6",
      label: t("PatchCore, then Claude Opus", "PatchCore y luego Claude Opus"),
      detail: t(
        `The same, with a larger AI model (${OPUS}).`,
        `Lo mismo, con un modelo de IA más grande (${OPUS}).`,
      ),
      row: opusResult(),
    },
  ];
  const approaches = APPROACHES.map((mode) => ({
    mode,
    ...approach(t)[mode],
    missed: missed(result(mode)),
    stopped: stoppedPer100(result(mode)),
    used: mode === "vlm_fewshot",
  }));
  const missedLabel = t(
    `defects missed, out of ${results.defective}`,
    `defectos que se escaparon, de ${results.defective}`,
  );
  const stoppedLabel = t(
    "good boards stopped by mistake, out of every 100",
    "placas buenas detenidas por error, de cada 100",
  );
  const still = Math.round(workload(chosen, 0.01) * 100);

  return (
    <div className="space-y-10">
      <div className="max-w-3xl">
        <h1 className="font-medium text-ink-2">{t("How it was evaluated", "Cómo se evaluó")}</h1>
        <p className="mt-1 text-[1.75rem] leading-tight font-semibold text-pretty">
          {t(
            `We tested four approaches on ${results.boards} real board photos. The best one caught ${caught(chosen)} of ${results.defective} defects.`,
            `Probamos cuatro enfoques con ${results.boards} fotos de placas reales. El mejor detectó ${caught(chosen)} de ${results.defective} defectos.`,
          )}
        </p>
      </div>

      <Section title={t("The four approaches", "Los cuatro enfoques")}>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {approaches.map(({ mode, name, text, missed, stopped, used }) => (
            <li
              key={mode}
              className={`flex flex-col rounded-md bg-sheet ${used ? "border-2 border-action p-[15px]" : "border p-4"}`}
            >
              {/* Side by side, every card keeps this line, so the names start at the same height. */}
              <p
                className={`min-h-6 text-sm font-semibold text-action ${used ? "" : "max-sm:hidden"}`}
              >
                {used && t("Used in this app", "El que usa esta app")}
              </p>
              <div className="flex items-start gap-1">
                <h3 className="text-lg leading-snug font-semibold">{name}</h3>
                <Help term={mode} />
              </div>
              <p className="mt-1 mb-4 text-sm text-ink-2">{text}</p>
              <dl className="mt-auto space-y-3 border-t pt-3">
                {[
                  [missedLabel, missed],
                  [stoppedLabel, stopped],
                ].map(([label, value]) => (
                  <div key={label} className="grid grid-cols-[3rem_minmax(0,1fr)] items-center">
                    <dt className="order-2 text-sm leading-snug">{label}</dt>
                    <dd className="order-1 text-3xl leading-none font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      </Section>

      <Section
        title={t("Side by side", "Lado a lado")}
        note={t("In both charts, shorter is better.", "En las dos gráficas, más corto es mejor.")}
      >
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Sheet
            level={3}
            title={t("Defects that got through", "Defectos que se escaparon")}
            note={t(`Out of ${results.defective}`, `De ${results.defective}`)}
          >
            <ApproachBars
              bars={approaches.map((a) => ({ name: a.name, value: a.missed, highlighted: a.used }))}
            />
          </Sheet>
          <Sheet
            level={3}
            title={t("Good boards stopped by mistake", "Placas buenas detenidas por error")}
            note={t("Out of every 100", "De cada 100")}
          >
            <ApproachBars
              bars={approaches.map((a) => ({
                name: a.name,
                value: a.stopped,
                highlighted: a.used,
              }))}
            />
          </Sheet>
        </div>
      </Section>

      <div className="grid gap-x-12 gap-y-8 lg:grid-cols-2">
        <Section title={t("Why we chose this one", "Por qué elegimos este")}>
          <p>
            {t(
              "A defect that gets out costs far more than a second look by a person, so we chose the approach that misses the fewest.",
              "Un defecto que se escapa cuesta mucho más que una segunda revisión por una persona, así que elegimos el enfoque que menos deja escapar.",
            )}{" "}
            {t(
              `No approach met both of the client's goals (catch at least ${formatPercent(results.targets.recall, 0)} of defects and stop at most ${formatPercent(results.targets.false_alarm_rate, 0)} of good boards), so a person checks every board that is stopped.`,
              `Ningún enfoque cumplió las dos metas del cliente (detectar al menos el ${formatPercent(results.targets.recall, 0)} de los defectos y detener como máximo el ${formatPercent(results.targets.false_alarm_rate, 0)} de las placas buenas), así que una persona revisa cada placa detenida.`,
            )}
          </p>
        </Section>
        <Section title={t("What didn't work", "Lo que no funcionó")}>
          <p>
            {t(
              `We expected the detector and the AI to do best together: the detector would find the suspicious boards, and the AI would clear the false alarms. It did stop the fewest good boards, but ${hybrid.missed} defects got through, the most of all. The detector let ${hybrid.missed_by_patchcore} pass before the AI could see them, and the AI let ${hybrid.missed_by_vlm} more pass.`,
              `Esperábamos que el detector y la IA juntos fueran lo mejor: el detector encontraría las placas sospechosas y la IA descartaría las falsas alarmas. Sí fue el que menos placas buenas detuvo, pero se le escaparon ${hybrid.missed} defectos, más que a ningún otro. El detector dejó pasar ${hybrid.missed_by_patchcore} antes de que la IA pudiera verlos, y la IA dejó pasar otros ${hybrid.missed_by_vlm}.`,
            )}
          </p>
        </Section>
        <Section title={t("What it means for the client", "Qué significa para el cliente")}>
          <p>
            {t(
              `Today a person checks every board. With this approach, a person would check about ${still} of every 100.`,
              `Hoy una persona revisa todas las placas. Con este enfoque revisaría unas ${still} de cada 100.`,
            )}
          </p>
          <p className="mt-2 text-sm text-ink-2">
            {t(
              "This is an estimate for a fictional client. It assumes that 1 in 100 boards arrives with a defect, and only a trial in a real plant can confirm it.",
              "Es una estimación para un cliente ficticio. Supone que 1 de cada 100 placas llega con un defecto, y solo una prueba en una planta real puede confirmarla.",
            )}
          </p>
        </Section>
        <Section title={t("How we kept it fair", "Cómo cuidamos que fuera justo")}>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              {t(
                "The system had never seen any of these photos.",
                "El sistema nunca había visto ninguna de estas fotos.",
              )}
            </li>
            <li>
              {t(
                "The rules were set before the test.",
                "Las reglas se fijaron antes de la prueba.",
              )}
            </li>
            <li>
              {t(
                "The test was run only once, and nothing was adjusted afterwards.",
                "La prueba se hizo una sola vez y después no se ajustó nada.",
              )}
            </li>
          </ul>
        </Section>
      </div>

      <Fold
        title={t("For technical readers", "Para lectores técnicos")}
        note={t(
          "Every table, the settings, the method, the code and the decisions",
          "Todas las tablas, los ajustes, el método, el código y las decisiones",
        )}
      >
        <div className="space-y-10">
          <ul className="flex flex-wrap gap-x-8 gap-y-1">
            <li>
              <strong className="font-semibold">Claude</strong>{" "}
              {t("is the AI that describes what it sees.", "es la IA que describe lo que ve.")}
              <Help term="vlm" />
            </li>
            <li>
              <strong className="font-semibold">PatchCore</strong>{" "}
              {t(
                "only says how different a board looks from good ones.",
                "solo dice qué tan distinta se ve una placa de las buenas.",
              )}
              <Help term="patchcore" />
            </li>
          </ul>

          <Part
            title={t(
              "Defects caught against false alarms",
              "Defectos detectados contra falsas alarmas",
            )}
            note={t(
              "Higher is better, and further left is better. The green corner is what the client asked for. Nothing reached it.",
              "Más arriba es mejor, y más a la izquierda también. La esquina verde es lo que pidió el cliente. Nada llegó ahí.",
            )}
          >
            <div className="max-w-3xl">
              <TradeoffChart
                targets={results.targets}
                points={rows.map(({ label, row }) => ({
                  name: label,
                  recall: row.recall,
                  falseAlarms: row.false_alarm_rate,
                }))}
              />
            </div>
          </Part>

          <Part
            title={t(
              "Results of each way of inspecting",
              "Resultados de cada forma de inspeccionar",
            )}
            note={t(
              `The AI model is ${MODEL}, except where noted. ✓ means it meets what the client asked for.`,
              `El modelo de IA es ${MODEL}, salvo donde se indica. ✓ significa que cumple lo que pidió el cliente.`,
            )}
          >
            <p className="mb-4 max-w-3xl">
              {t(
                `How to read it: in the row “Claude with examples”, a recall of ${formatPercent(chosen.recall)} means that it caught ${caught(chosen)} of the ${results.defective} defects. False alarms of ${formatPercent(chosen.false_alarm_rate)} mean that it stopped ${stoppedByMistake(chosen)} of ${results.good} good boards by mistake.`,
                `Cómo leerla: en la fila “Claude con ejemplos”, un recall de ${formatPercent(chosen.recall)} quiere decir que detectó ${caught(chosen)} de los ${results.defective} defectos. Un ${formatPercent(chosen.false_alarm_rate)} de falsas alarmas quiere decir que detuvo por error ${stoppedByMistake(chosen)} de ${results.good} placas buenas.`,
              )}
            </p>
            <TableScroll
              label={t(
                "Results of each way of inspecting",
                "Resultados de cada forma de inspeccionar",
              )}
            >
              <table className={`${tableClass} min-w-[48rem]`}>
                <thead>
                  <tr>
                    <th scope="col">{t("Way of inspecting", "Forma de inspeccionar")}</th>
                    <th scope="col">
                      {t("Defects caught (recall)", "Defectos detectados (recall)")}
                      <Help term="recall" />
                    </th>
                    <th scope="col">{t("Likely range", "Rango probable")}</th>
                    <th scope="col">
                      {t("False alarms", "Falsas alarmas")}
                      <Help term="falseAlarm" />
                    </th>
                    <th scope="col">{t("Named the right defect", "Nombró bien el defecto")}</th>
                    <th scope="col">
                      {t(
                        "Good boards a person must check",
                        "Placas buenas que una persona debe revisar",
                      )}
                    </th>
                    <th scope="col">{t("Boards the AI looked at", "Placas que miró la IA")}</th>
                    <th scope="col">
                      {t("Cost per board", "Costo por placa")}
                      <Help term="cost" />
                    </th>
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
                      <td className="whitespace-nowrap">
                        {recall(row)}
                        <span className="block text-ink-2">
                          {caught(row)} {t("of", "de")} {results.defective}
                        </span>
                      </td>
                      <td className="whitespace-nowrap">
                        {formatPercent(row.recall_low, 0)} {t("to", "a")}{" "}
                        {formatPercent(row.recall_high, 0)}
                      </td>
                      <td className="whitespace-nowrap">
                        {falseAlarms(row)}
                        <span className="block text-ink-2">
                          {stoppedByMistake(row)} {t("of", "de")} {results.good}
                        </span>
                      </td>
                      <td>{formatPercent(row.type_match_rate)}</td>
                      <td>{formatPercent(row.review_rate_good)}</td>
                      <td>{formatPercent(row.vlm_call_rate, 0)}</td>
                      <td>{formatCost(row.cost_per_board_usd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </Part>

          <Part
            title={t("Results for each model of board", "Resultados de cada modelo de placa")}
            note={t(
              "Defects caught, then false alarms. Each model has only 70 defective boards, so missing one lowers the first number by 1.4 points.",
              "Defectos detectados y luego falsas alarmas. Cada modelo tiene solo 70 placas con defecto, así que dejar escapar una baja el primer número 1.4 puntos.",
            )}
          >
            <TableScroll
              label={t("Results for each model of board", "Resultados de cada modelo de placa")}
            >
              <table className={tableClass}>
                <thead>
                  <tr>
                    <th scope="col" rowSpan={2}>
                      {t("Way of inspecting", "Forma de inspeccionar")}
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
                        {t("Defects caught", "Defectos detectados")}
                      </th>,
                      <th key={`${line}-false`} scope="col">
                        {t("False alarms", "Falsas alarmas")}
                      </th>,
                    ])}
                  </tr>
                </thead>
                <tbody>
                  {[
                    ...MODES.map((mode) => ({
                      name: modeLabel(mode, t),
                      get: (line: string) => result(mode, line),
                    })),
                    {
                      name: t("PatchCore, then Claude Opus", "PatchCore y luego Claude Opus"),
                      get: opusResult,
                    },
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
          </Part>

          <Part
            title={t(
              "Why filtering first missed more defects",
              "Por qué filtrar primero dejó escapar más defectos",
            )}
            note={t(
              `With PatchCore before Claude, ${hybrid.missed} of ${hybrid.defects} defective boards got through.`,
              `Con PatchCore antes de Claude se escaparon ${hybrid.missed} de ${hybrid.defects} placas con defecto.`,
            )}
          >
            <div
              role="img"
              aria-label={t(
                `${hybrid.missed_by_patchcore} let through by PatchCore, ${hybrid.missed_by_vlm} let through by Claude`,
                `${hybrid.missed_by_patchcore} que dejó pasar PatchCore, ${hybrid.missed_by_vlm} que dejó pasar Claude`,
              )}
              className="flex h-7 gap-0.5 text-sm font-medium"
            >
              <span
                className="flex items-center rounded-sm bg-part-1 px-2 text-on-part-1"
                style={{ flex: hybrid.missed_by_patchcore }}
              >
                {hybrid.missed_by_patchcore}
              </span>
              <span
                className="flex items-center rounded-sm bg-part-2 px-2 text-[#0b0b0b]"
                style={{ flex: hybrid.missed_by_vlm }}
              >
                {hybrid.missed_by_vlm}
              </span>
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-5 text-sm">
              <li className="flex items-center gap-2">
                <span className="size-3 rounded-sm bg-part-1" aria-hidden="true" />{" "}
                {t("Let through by PatchCore", "Las dejó pasar PatchCore")}
              </li>
              <li className="flex items-center gap-2">
                <span className="size-3 rounded-sm bg-part-2" aria-hidden="true" />{" "}
                {t("Let through by Claude", "Las dejó pasar Claude")}
              </li>
            </ul>
            <div className="mt-4 space-y-3">
              <p>
                <strong className="font-semibold">
                  {t("What the filter misses is lost.", "Lo que el filtro no ve se pierde.")}
                </strong>{" "}
                {t(
                  `PatchCore let ${hybrid.missed_by_patchcore} defective boards through, and Claude never saw them.`,
                  `PatchCore dejó pasar ${hybrid.missed_by_patchcore} placas con defecto y Claude nunca las vio.`,
                )}
              </p>
              <p>
                <strong className="font-semibold">
                  {t(
                    "It did better in practice than in the exam.",
                    "Le fue mejor en la práctica que en el examen.",
                  )}
                </strong>{" "}
                {t(
                  `PatchCore's threshold caught every defect in the practice photos, which had 30 defective boards of each model. On new boards it caught ${formatPercent(result("patchcore_only").recall)}, and on PCB2 only ${formatPercent(result("patchcore_only", "pcb2").recall)}.`,
                  `El umbral de PatchCore detectó todos los defectos en las fotos de práctica, que tenían 30 placas con defecto de cada modelo. En placas nuevas detectó el ${formatPercent(result("patchcore_only").recall)}, y en PCB2 solo el ${formatPercent(result("patchcore_only", "pcb2").recall)}.`,
                )}
              </p>
              <p>
                <strong className="font-semibold">
                  {t("It does save work.", "Sí ahorra trabajo.")}
                </strong>{" "}
                {t(
                  `Claude cleared ${hybrid.false_alarms_removed_by_vlm} of PatchCore's ${hybrid.patchcore_false_alarms} false alarms, so people review far fewer good boards. It can be turned on for a production line that needs that more.`,
                  `Claude descartó ${hybrid.false_alarms_removed_by_vlm} de las ${hybrid.patchcore_false_alarms} falsas alarmas de PatchCore, así que las personas revisan muchas menos placas buenas. Se puede activar en una línea de producción que necesite más eso.`,
                )}
              </p>
            </div>
          </Part>

          <Part
            title={t("How much the threshold matters", "Cuánto importa el umbral")}
            note={t(
              "What happens if PatchCore is allowed to miss more defects, to save work.",
              "Qué pasa si se le permite a PatchCore dejar escapar más defectos para ahorrar trabajo.",
            )}
          >
            <p className="mb-4 max-w-3xl">
              {t(
                "The threshold decides how different a board has to look before PatchCore gets suspicious.",
                "El umbral decide qué tan distinta debe verse una placa para que PatchCore sospeche.",
              )}
              <Help term="threshold" />
            </p>
            <LineChart
              title={t(
                "Defects caught in the exam, for each goal in the practice photos",
                "Defectos detectados en el examen, según la meta en las fotos de práctica",
              )}
              labelTitle={t("Goal in practice", "Meta en la práctica")}
              axisTitle={t(
                "Share of defects it had to catch in the practice photos",
                "Parte de los defectos que debía detectar en las fotos de práctica",
              )}
              labels={settings(t)
                .slice(0, 4)
                .map(([name, label]) => (name === "main" ? "98%" : label))}
              range={{ min: 0.75, ticks: [0.75, 0.8, 0.85, 0.9, 0.95, 1] }}
              format="percent"
              series={[
                {
                  name: t("PatchCore alone", "Solo PatchCore"),
                  color: "var(--color-series-1)",
                  values: settings(t)
                    .slice(0, 4)
                    .map(([name]) => setting(name, "patchcore_only").recall),
                },
                {
                  name: t("Both together", "Los dos juntos"),
                  color: "var(--color-series-2)",
                  values: settings(t)
                    .slice(0, 4)
                    .map(([name]) => setting(name, "hybrid").recall),
                },
              ]}
            />
            <p className="mt-6 mb-2 text-sm text-ink-2">
              {t(
                "PatchCore and Claude together, for each goal. Nothing was chosen by looking at these numbers.",
                "PatchCore y Claude juntos, con cada meta. Nada se eligió mirando estos números.",
              )}
            </p>
            <TableScroll
              label={t(
                "PatchCore and Claude together, for each goal",
                "PatchCore y Claude juntos, con cada meta",
              )}
            >
              <table className={tableClass}>
                <thead>
                  <tr>
                    <th scope="col">{t("Goal in practice", "Meta en la práctica")}</th>
                    <th scope="col">{t("Defects caught", "Defectos detectados")}</th>
                    <th scope="col">{t("False alarms", "Falsas alarmas")}</th>
                    <th scope="col">{t("Boards the AI looked at", "Placas que miró la IA")}</th>
                    <th scope="col">{t("Cost per board", "Costo por placa")}</th>
                  </tr>
                </thead>
                <tbody>
                  {settings(t).map(([name, label]) => {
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
              {t(
                "A lower goal saves work for the AI, and more defects get through.",
                "Una meta más baja le ahorra trabajo a la IA y se escapan más defectos.",
              )}
            </p>
          </Part>

          <Part
            title={t(
              "How each model of board is inspected",
              "Cómo se inspecciona cada modelo de placa",
            )}
            note={t(
              "Its settings, and the defects the AI looks for",
              "Sus ajustes y los defectos que busca la IA",
            )}
          >
            <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
              {productLines.map((line) => (
                <section key={line.id}>
                  <h4 className="font-semibold">{lineName(line.id)}</h4>
                  <p className="text-sm text-ink-2">
                    {modeLabel(line.mode, t)} (<Code>{line.mode}</Code>),{" "}
                    {t("PatchCore's threshold", "umbral de PatchCore")} {line.anomaly_threshold}
                  </p>
                  <div className="mt-2 flex gap-2">
                    {line.references.map((reference, i) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={reference.id}
                        src={reference.url}
                        alt={`${lineName(line.id)}, ${t("reference", "referencia")} ${i + 1}`}
                        loading="lazy"
                        className="aspect-[4/3] w-28 rounded-sm border object-cover"
                      />
                    ))}
                  </div>
                  <dl className="mt-2 space-y-1 text-sm">
                    {line.defect_types.map((type) => (
                      <div key={type.id}>
                        <dt className="inline font-medium">{capitalize(typeName(type.id, t))}: </dt>
                        <dd className="inline text-ink-2">{catalogText(type.description, t)}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          </Part>

          <Part
            title={t("The client and how the work is done", "El cliente y cómo se trabaja")}
            note={t(
              "An invented case, used to decide what was good enough",
              "Un caso inventado, que sirvió para decidir qué era suficiente",
            )}
          >
            <dl className="grid gap-x-10 gap-y-3 md:grid-cols-2">
              {client(t).map(([term, text]) => (
                <div key={term}>
                  <dt className="text-sm text-ink-2">{term}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
            <ol className="mt-5 grid gap-x-10 gap-y-3 border-t pt-4 md:grid-cols-2">
              {steps(t).map(([title, text], i) => (
                <li key={title}>
                  <span className="font-medium">
                    {i + 1}. {title}
                  </span>
                  <span className="block text-ink-2">{text}</span>
                </li>
              ))}
            </ol>
            <p className="mt-4">
              <ExternalLink href={BRIEF_URL}>
                {t("Client brief", "Resumen del cliente (en inglés)")}
              </ExternalLink>
            </p>
          </Part>

          <Part title={t("How it was measured", "Cómo se midió")}>
            <div className="grid gap-x-10 gap-y-5 md:grid-cols-2">
              {[
                [
                  t(
                    "Practice photos and exam photos never mix",
                    "Las fotos de práctica y las del examen nunca se mezclan",
                  ),
                  t(
                    "30% of the test photos were for practice: with them the settings, the instructions and the AI model were chosen. The numbers here come only from the other 70%.",
                    "El 30% de las fotos de prueba fue para practicar: con ellas se eligieron los ajustes, las instrucciones y el modelo de IA. Estos números salen solo del otro 70%.",
                  ),
                ],
                [
                  t("One attempt", "Un solo intento"),
                  t(
                    "Everything was decided before the exam, which was taken once. Nothing was adjusted afterwards.",
                    "Todo se decidió antes del examen, que se hizo una sola vez. Después no se ajustó nada.",
                  ),
                ],
                [
                  t("The same boards for all", "Las mismas placas para todos"),
                  t(
                    "Every way of inspecting saw the same photos. The threshold table uses those same answers.",
                    "Todas las formas de inspeccionar vieron las mismas fotos. La tabla del umbral usa esas mismas respuestas.",
                  ),
                ],
                [
                  t("What the numbers cannot say", "Lo que los números no pueden decir"),
                  t(
                    "Half of these boards are defective, far more than in a factory, and the photos were taken in a tidy laboratory. The results are enough to choose a way of inspecting and try it in a plant. They cannot prove how many bad boards in a million would get out.",
                    "La mitad de estas placas tiene defecto, muchas más que en una fábrica, y las fotos se tomaron en un laboratorio ordenado. Los resultados bastan para elegir una forma de inspeccionar y probarla en una planta. No pueden demostrar cuántas placas malas de cada millón se escaparían.",
                  ),
                ],
              ].map(([title, text]) => (
                <div key={title}>
                  <h4 className="font-medium">{title}</h4>
                  <p className="mt-0.5 text-ink-2">{text}</p>
                </div>
              ))}
            </div>
          </Part>
          <p className="flex flex-wrap gap-x-6 gap-y-2 pt-4">
            <ExternalLink href={DECISIONS_URL}>
              {t("Decision log", "Registro de decisiones")} (decisions.md)
            </ExternalLink>
            <ExternalLink href={REPO_URL}>
              {t("Code of the project", "Código del proyecto")}
            </ExternalLink>
            <ExternalLink href={MODELS_URL}>
              {t("PatchCore models", "Modelos de PatchCore")}
            </ExternalLink>
          </p>
        </div>
      </Fold>
    </div>
  );
}
