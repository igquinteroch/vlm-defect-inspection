"use client";

import { LineChart } from "@/components/line-chart";
import { TradeoffChart } from "@/components/tradeoff-chart";
import { ExternalLink, Fold, PageHeader, Sheet, tableClass, TableScroll } from "@/components/ui";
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
  LINES,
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
    "The anomaly score alone decides. No language model.",
    "Decide solo la puntuación de anomalía. Sin modelo de lenguaje.",
  ),
  vlm_only: t("Claude sees the photo and nothing else.", "Claude ve la foto y nada más."),
  vlm_fewshot: t(
    "Claude also sees two photos of good boards. Default in the app.",
    "Claude ve también dos fotos de placas buenas. Es el modo normal de la app.",
  ),
  hybrid: t(
    "PatchCore filters first. Claude sees only the boards it flags.",
    "PatchCore filtra primero. Claude solo ve las placas que marca.",
  ),
});

const settings = (t: T): [string, string][] => [
  ["main", t("98% (used)", "98% (usado)")],
  ["recall_95%", "95%"],
  ["recall_90%", "90%"],
  ["recall_80%", "80%"],
  ["anomalib", t("Default 0.5", "0.5 de fábrica")],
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
      <span className="sr-only">{t("meets the target", "cumple la meta")}</span>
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
      "Tier 1 supplier of control boards for cars and medical devices",
      "Proveedor Tier 1 de placas de control para autos y equipo médico",
    ),
  ],
  [t("Plant", "Planta"), t("Guadalajara, Mexico", "Guadalajara, México")],
  [t("Today", "Hoy"), t("An operator looks at every board", "Un operador mira cada placa")],
  [
    t("What is at stake", "Qué está en juego"),
    t(
      "An escaped defect can mean a recall or a safety risk",
      "Un defecto que se escapa puede terminar en un retiro de producto o un riesgo de seguridad",
    ),
  ],
];

const steps = (t: T) => [
  [
    t("Photo", "Foto"),
    t(
      "The station sends one photo per board, alone or as part of a batch.",
      "La estación envía una foto por placa, sola o como parte de un lote.",
    ),
  ],
  [
    t("System report", "Reporte del sistema"),
    t(
      "Claude compares it with photos of good boards and reports the defect.",
      "Claude la compara con fotos de placas buenas y reporta el defecto.",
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
      "The decision is final. It feeds the metrics and stays as a label for later tuning.",
      "La decisión es definitiva. Alimenta las métricas y queda como etiqueta para ajustes futuros.",
    ),
  ],
];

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
      detail: t(`Secondary run with ${OPUS}.`, `Corrida secundaria con ${OPUS}.`),
      row: opusResult(),
    },
  ];
  const conclusions = [
    {
      value: `${caught(chosen)} ${t("of", "de")} ${results.defective}`,
      title: t("defects caught", "defectos detectados"),
      text: t(
        "Claude with two example photos missed only one, the fewest of all. It is what this site uses.",
        "Claude con dos fotos de ejemplo solo dejó escapar uno, menos que ningún otro. Es lo que usa este sitio.",
      ),
    },
    {
      value: formatPercent(chosen.false_alarm_rate, 0),
      title: t("of good boards flagged by mistake", "de las placas buenas marcadas por error"),
      text: t(
        `More than the ${formatPercent(results.targets.false_alarm_rate, 0)} the client asked for. No option met both targets, so a person checks every flag.`,
        `Más que el ${formatPercent(results.targets.false_alarm_rate, 0)} que pidió el cliente. Ninguna opción cumplió las dos metas, así que una persona revisa cada marca.`,
      ),
    },
    {
      value: formatPercent(workload(chosen, 0.01), 0),
      title: t("of boards still need a person", "de las placas todavía necesitan a una persona"),
      text: t(
        "Today it is all of them. This assumes that 1% of boards arrive defective.",
        "Hoy son todas. Supone que el 1% de las placas llega con defecto.",
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title={t("How it was evaluated", "Cómo se evaluó")}>
        {t(
          `Four ways to inspect the same ${results.boards} boards, ${results.defective} of them defective. None was used to tune the system.`,
          `Cuatro formas de inspeccionar las mismas ${results.boards} placas, ${results.defective} de ellas con defecto. Ninguna se usó para ajustar el sistema.`,
        )}
      </PageHeader>

      <div className="grid grid-cols-1 items-stretch gap-4 pb-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Sheet
          title={t(
            "Defects caught against false alarms",
            "Defectos detectados contra falsas alarmas",
          )}
          note={t(
            "The green corner meets both of the client's targets. Nothing reached it.",
            "La esquina verde cumple las dos metas del cliente. Nada llegó ahí.",
          )}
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
        <section
          aria-label={t("Conclusions", "Conclusiones")}
          className="grid gap-px rounded-md border bg-rule"
        >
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
        title={t("Results by mode", "Resultados por modo")}
        note={t(
          `All with ${MODEL} except where noted. ✓ marks a target that is met.`,
          `Todo con ${MODEL} salvo donde se indica. ✓ marca una meta cumplida.`,
        )}
      >
        <TableScroll label={t("Results by mode", "Resultados por modo")}>
          <table className={`${tableClass} min-w-[48rem]`}>
            <thead>
              <tr>
                <th scope="col">{t("Mode", "Modo")}</th>
                <th scope="col">Recall</th>
                <th scope="col">{t("95% interval", "Intervalo del 95%")}</th>
                <th scope="col">{t("False alarms", "Falsas alarmas")}</th>
                <th scope="col">{t("Right defect type", "Tipo de defecto correcto")}</th>
                <th scope="col">
                  {t("Good boards sent to review", "Placas buenas enviadas a revisión")}
                </th>
                <th scope="col">{t("Boards sent to the VLM", "Placas enviadas al VLM")}</th>
                <th scope="col">{t("Cost per board", "Costo por placa")}</th>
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
                    {formatPercent(row.recall_low, 0)} {t("to", "a")}{" "}
                    {formatPercent(row.recall_high, 0)}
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
        title={t("Results by product line", "Resultados por línea de producto")}
        note={t(
          "Recall, then false alarms. With 70 defective boards per line, one missed defect moves recall by 1.4 points.",
          "Recall y luego falsas alarmas. Con 70 placas defectuosas por línea, un defecto no detectado mueve el recall 1.4 puntos.",
        )}
      >
        <TableScroll label={t("Results by product line", "Resultados por línea de producto")}>
          <table className={tableClass}>
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>
                  {t("Mode", "Modo")}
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
      </Fold>

      <Fold
        title={t(
          "Why the hybrid missed more defects",
          "Por qué el híbrido dejó escapar más defectos",
        )}
        note={t(
          `${hybrid.missed} of ${hybrid.defects} defective boards got through.`,
          `Se escaparon ${hybrid.missed} de ${hybrid.defects} placas defectuosas.`,
        )}
      >
        <div
          role="img"
          aria-label={t(
            `${hybrid.missed_by_patchcore} missed by PatchCore, ${hybrid.missed_by_vlm} rejected by the VLM`,
            `${hybrid.missed_by_patchcore} no detectadas por PatchCore, ${hybrid.missed_by_vlm} descartadas por el VLM`,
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
            {t("Passed by PatchCore", "Aprobadas por PatchCore")}
          </li>
          <li className="flex items-center gap-2">
            <span className="size-3 rounded-sm bg-part-2" aria-hidden="true" />{" "}
            {t("Rejected by the VLM", "Descartadas por el VLM")}
          </li>
        </ul>
        <div className="mt-4 space-y-3">
          <p>
            <strong className="font-semibold">
              {t("The first filter sets the ceiling.", "El primer filtro pone el techo.")}
            </strong>{" "}
            {t(
              `PatchCore passed ${hybrid.missed_by_patchcore} defective boards, and the VLM never saw them. It cannot recover a board it does not get.`,
              `PatchCore aprobó ${hybrid.missed_by_patchcore} placas defectuosas y el VLM nunca las vio. No puede recuperar una placa que no recibe.`,
            )}
          </p>
          <p>
            <strong className="font-semibold">
              {t("The threshold did not carry over.", "El umbral no se trasladó bien.")}
            </strong>{" "}
            {t(
              `It caught every defect in calibration, with 30 defective boards per line, and ${formatPercent(result("patchcore_only").recall)} on new boards. On PCB2 it caught ${formatPercent(result("patchcore_only", "pcb2").recall)}.`,
              `Detectó todos los defectos en la calibración, con 30 placas defectuosas por línea, y el ${formatPercent(result("patchcore_only").recall)} en placas nuevas. En PCB2 detectó el ${formatPercent(result("patchcore_only", "pcb2").recall)}.`,
            )}
          </p>
          <p>
            <strong className="font-semibold">
              {t("The filter itself worked.", "El filtro en sí funcionó.")}
            </strong>{" "}
            {t(
              `The VLM removed ${hybrid.false_alarms_removed_by_vlm} of PatchCore's ${hybrid.patchcore_false_alarms} false alarms. The hybrid suits a line where review time is the bottleneck, and it can be turned on per line.`,
              `El VLM quitó ${hybrid.false_alarms_removed_by_vlm} de las ${hybrid.patchcore_false_alarms} falsas alarmas de PatchCore. El híbrido conviene en una línea donde el cuello de botella es el tiempo de revisión, y se puede activar por línea.`,
            )}
          </p>
        </div>
      </Fold>

      <Fold
        title={t("How much the threshold matters", "Cuánto importa el umbral")}
        note={t(
          "Recall when PatchCore's threshold aims for a lower recall in calibration.",
          "Recall cuando el umbral de PatchCore apunta a un recall menor en la calibración.",
        )}
      >
        <LineChart
          title={t("Recall by calibration target", "Recall según la meta de calibración")}
          labelTitle={t("Calibration target", "Meta de calibración")}
          axisTitle={t(
            "Recall target used in calibration",
            "Meta de recall usada en la calibración",
          )}
          labels={settings(t)
            .slice(0, 4)
            .map(([name, label]) => (name === "main" ? "98%" : label))}
          range={{ min: 0.75, ticks: [0.75, 0.8, 0.85, 0.9, 0.95, 1] }}
          format="percent"
          series={[
            {
              name: "patchcore_only",
              color: "var(--color-series-1)",
              values: settings(t)
                .slice(0, 4)
                .map(([name]) => setting(name, "patchcore_only").recall),
            },
            {
              name: "hybrid",
              color: "var(--color-series-2)",
              values: settings(t)
                .slice(0, 4)
                .map(([name]) => setting(name, "hybrid").recall),
            },
          ]}
        />
        <p className="mt-6 mb-2 text-sm text-ink-2">
          {t(
            "The hybrid at each threshold. For reading only: no threshold was chosen with these numbers.",
            "El híbrido con cada umbral. Solo informativo: ningún umbral se eligió con estos números.",
          )}
        </p>
        <TableScroll label={t("Hybrid at each threshold", "El híbrido con cada umbral")}>
          <table className={tableClass}>
            <thead>
              <tr>
                <th scope="col">{t("Calibration target", "Meta de calibración")}</th>
                <th scope="col">Recall</th>
                <th scope="col">{t("False alarms", "Falsas alarmas")}</th>
                <th scope="col">{t("Sent to the VLM", "Enviadas al VLM")}</th>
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
            "Aiming for a lower recall saves VLM calls and loses defects at every step.",
            "Apuntar a un recall menor ahorra llamadas al VLM y pierde defectos en cada paso.",
          )}
        </p>
      </Fold>

      <Fold
        title={t("Configuration of each line", "Configuración de cada línea")}
        note={t("Mode, threshold and defect catalog", "Modo, umbral y catálogo de defectos")}
      >
        <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
          {productLines.map((line) => (
            <section key={line.id}>
              <h3 className="font-semibold">{lineName(line.id)}</h3>
              <p className="text-sm text-ink-2">
                {modeLabel(line.mode, t)} (<Code>{line.mode}</Code>),{" "}
                {t("PatchCore threshold", "umbral de PatchCore")} {line.anomaly_threshold}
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
      </Fold>

      <Fold
        title={t("The client and the workflow", "El cliente y el flujo de trabajo")}
        note={t("A fictional case that set the targets", "Un caso ficticio que definió las metas")}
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
      </Fold>

      <Fold title={t("How it was measured", "Cómo se midió")}>
        <div className="grid gap-x-10 gap-y-5 md:grid-cols-2">
          {[
            [
              t(
                "Calibration and evaluation never mix",
                "Calibración y evaluación nunca se mezclan",
              ),
              t(
                "30% of the test photos were set aside to choose thresholds, prompts and the model. The numbers here come only from the other 70%.",
                "El 30% de las fotos de prueba se apartó para elegir umbrales, prompts y modelo. Estos números salen solo del otro 70%.",
              ),
            ],
            [
              t("One run", "Una sola corrida"),
              t(
                "The configurations were declared before the evaluation, and it ran once. Nothing was adjusted afterwards.",
                "Las configuraciones se declararon antes de la evaluación, que corrió una sola vez. Después no se ajustó nada.",
              ),
            ],
            [
              t("Same boards for every mode", "Las mismas placas para todos los modos"),
              t(
                "All modes saw the same photos. The threshold table reuses the same model replies.",
                "Todos los modos vieron las mismas fotos. La tabla de umbrales reutiliza las mismas respuestas del modelo.",
              ),
            ],
            [
              t("What the numbers cannot say", "Lo que los números no pueden decir"),
              t(
                "Half of these boards are defective, unlike on a real line, and VisA is a clean lab dataset. The results can choose a strategy and justify a pilot. They cannot prove an escape rate in parts per million.",
                "La mitad de estas placas tiene defecto, a diferencia de una línea real, y VisA es un dataset limpio de laboratorio. Los resultados sirven para elegir una estrategia y justificar un piloto. No pueden demostrar una tasa de escape en partes por millón.",
              ),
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
        <ExternalLink href={DECISIONS_URL}>
          {t("Decision log", "Registro de decisiones")} (decisions.md)
        </ExternalLink>
        <ExternalLink href={REPO_URL}>
          {t("Code and evaluation runner", "Código y programa de evaluación")}
        </ExternalLink>
        <ExternalLink href={MODELS_URL}>
          {t("PatchCore models", "Modelos de PatchCore")}
        </ExternalLink>
      </p>
    </div>
  );
}
