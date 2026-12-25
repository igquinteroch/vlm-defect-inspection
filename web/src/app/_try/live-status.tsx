"use client";

import { LoaderCircle } from "lucide-react";

import { Notice } from "@/components/ui";
import { useDataMode } from "@/lib/data-mode";
import { errorText } from "@/lib/errors";
import { usePreferences } from "@/lib/preferences";
import type { Run } from "@/lib/use-live-runs";

/** How many real inspections are left, or why there are none. */
export function LiveCounter() {
  const { t } = usePreferences();
  const { backend, access, checkAgain } = useDataMode();
  const left = access?.remaining_today;
  if (backend === "offline") {
    return (
      <p role="status" className="text-sm text-ink-2">
        {t(
          "Live inspection is off right now.",
          "La inspección en vivo está apagada en este momento.",
        )}{" "}
        <button type="button" onClick={checkAgain} className="underline underline-offset-2">
          {t("Check again", "Volver a comprobar")}
        </button>
      </p>
    );
  }
  return (
    <p role="status" className="text-sm text-ink-2">
      {backend !== "online"
        ? t("Starting the live backend…", "Encendiendo el servidor…")
        : left === 0
          ? t(
              "No live inspections left today. Come back tomorrow.",
              "Ya no quedan inspecciones en vivo hoy. Vuelve mañana.",
            )
          : left == null
            ? t(
                "A new inspection takes a few seconds.",
                "Una inspección nueva tarda unos segundos.",
              )
            : t(
                `${left} live ${left === 1 ? "inspection" : "inspections"} left today.`,
                left === 1
                  ? "Te queda 1 inspección en vivo hoy."
                  : `Te quedan ${left} inspecciones en vivo hoy.`,
              )}
    </p>
  );
}

/** What is happening while a real inspection has no verdict yet. */
export function RunProgress({ run }: { run: Run }) {
  const { t } = usePreferences();
  const { preparing } = useDataMode();
  if (run.state === "error") {
    return <Notice tone="error" title={errorText(run.error ?? "", t)} />;
  }
  if (run.state === "done") return null;
  return (
    <div role="status" className="flex gap-3 rounded-md border bg-sheet px-4 py-3.5">
      <LoaderCircle
        className="mt-0.5 size-5 shrink-0 animate-spin text-action"
        aria-hidden="true"
      />
      <div>
        <p className="font-medium">
          {run.state === "waking"
            ? t("Starting the live backend…", "Encendiendo el servidor…")
            : run.hybrid
              ? t(
                  "An anomaly detector checks the board first…",
                  "Un detector de anomalías revisa primero la placa…",
                )
              : t("The AI is looking at the board…", "La IA está viendo la placa…")}
        </p>
        <p className="text-sm text-ink-2">
          {run.state === "waking"
            ? t(
                "It sleeps when nobody uses it. This can take a minute.",
                "Se apaga cuando nadie lo usa. Puede tardar un minuto.",
              )
            : run.hybrid
              ? t(
                  "On this line, an anomaly detector goes before the AI model. If the backend was asleep, that can take two minutes.",
                  "En esta línea, un detector de anomalías va antes que el modelo de IA. Si el servidor estaba apagado, puede tardar dos minutos.",
                )
              : preparing
                ? t(
                    "The backend was asleep, so this verdict can take half a minute. The heatmap follows.",
                    "El servidor estaba apagado, así que este veredicto puede tardar medio minuto. Después llega el mapa de calor.",
                  )
                : t(
                    "The verdict comes first and the heatmap follows.",
                    "Primero llega el veredicto y después el mapa de calor.",
                  )}
        </p>
      </div>
    </div>
  );
}
