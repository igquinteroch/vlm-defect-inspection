"use client";

import { Upload } from "lucide-react";
import { type DragEvent, useCallback, useId, useState } from "react";

import { LinePicker } from "@/components/line-picker";
import { Button, Fold, Notice } from "@/components/ui";
import { demoSource } from "@/lib/api/demo";
import { problemWith } from "@/lib/batch";
import { useDataMode } from "@/lib/data-mode";
import { errorText } from "@/lib/errors";
import { lineName } from "@/lib/format";
import { usePreferences } from "@/lib/preferences";
import type { useLiveRuns } from "@/lib/use-live-runs";
import { useQuery } from "@/lib/use-query";

import { LiveCounter, RunProgress } from "./live-status";
import { ResultView } from "./result-view";

const KEY = "upload";

export function UploadPhoto({ live }: { live: ReturnType<typeof useLiveRuns> }) {
  const { t } = usePreferences();
  const { access, backend, prepare } = useDataMode();
  const lines = useQuery(useCallback(() => demoSource.lines(), []));
  const [line, setLine] = useState("pcb1");
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputId = useId();
  const run = live.runs[KEY];
  const off = backend === "offline" || access?.remaining_today === 0;
  const days = access?.visitor_retention_days ?? 7;
  const example = lines.data?.find((l) => l.id === line)?.references[0];

  const choose = (list: FileList | null) => {
    const chosen = list?.[0];
    if (!chosen) return;
    const wrong = problemWith(chosen);
    setProblem(wrong && `${chosen.name}: ${wrong}`);
    setFile(wrong ? null : chosen);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    choose(e.dataTransfer.files);
  };

  return (
    <Fold
      title={t("Upload your own photo", "Sube tu propia foto")}
      note={t(
        "Works with the four boards of this demo. No photo at hand? Download the samples above.",
        "Funciona con las cuatro placas de esta demo. ¿No tienes una foto? Descarga las muestras de arriba.",
      )}
      onOpen={prepare}
    >
      {run?.state === "done" && run.inspection ? (
        <div className="space-y-4">
          <ResultView
            title={t("Live result, just now", "Resultado en vivo, de este momento")}
            inspection={run.inspection}
          />
          <Button
            variant="secondary"
            onClick={() => {
              live.clear(KEY);
              setFile(null);
            }}
          >
            {t("Inspect another photo", "Inspeccionar otra foto")}
          </Button>
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div>
            <p className="mb-2 font-medium">{t("1. Which board is it?", "1. ¿Qué placa es?")}</p>
            <LinePicker
              lines={["pcb1", "pcb2", "pcb3", "pcb4"]}
              value={line}
              onChange={(next) => next && setLine(next)}
              disabled={live.busy}
            />
            {example && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={example.url}
                alt={t(`A good ${lineName(line)} board`, `Una placa ${lineName(line)} buena`)}
                loading="lazy"
                className="mt-3 aspect-[4/3] w-full max-w-56 rounded-sm border object-cover"
              />
            )}
          </div>
          <div className="space-y-4">
            <p className="font-medium">{t("2. Choose the photo", "2. Elige la foto")}</p>
            {access?.admin !== true && (
              <Notice title={t("Do not upload private images", "No subas imágenes privadas")}>
                {t(
                  `Your photo is sent to Anthropic, the AI provider. This site deletes it after ${days} days. It is not listed anywhere, but anyone with the link to a result can open it.`,
                  `Tu foto se envía a Anthropic, el proveedor de la IA. Este sitio la borra después de ${days} días. No aparece en ninguna lista, pero quien tenga el enlace a un resultado puede abrirla.`,
                )}
              </Notice>
            )}
            <label
              htmlFor={inputId}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={drop}
              className={`flex flex-col items-center rounded-md border-2 border-dashed px-6 py-8 text-center has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus ${
                dragging ? "border-action bg-ok-bg" : "border-rule-strong hover:bg-well"
              }`}
            >
              <Upload className="mb-2 size-6 text-action" aria-hidden="true" />
              <span className="font-medium break-all">
                {file
                  ? file.name
                  : t("Choose a photo or drop it here", "Elige una foto o arrástrala aquí")}
              </span>
              <span className="mt-1 text-sm text-ink-2">
                {t("JPEG or PNG, up to 10 MB", "JPEG o PNG, hasta 10 MB")}
              </span>
              <input
                id={inputId}
                type="file"
                accept="image/jpeg,image/png"
                onChange={(e) => choose(e.target.files)}
                className="sr-only"
              />
            </label>
            {problem && <Notice tone="error" title={errorText(problem, t)} />}
            {run && <RunProgress run={run} />}
            <div className="flex flex-wrap items-center gap-4">
              <Button
                disabled={!file || live.busy || off}
                onClick={() => file && void live.start(KEY, line, async () => file)}
              >
                {t("Inspect this photo", "Inspeccionar esta foto")}
              </Button>
              <LiveCounter />
            </div>
          </div>
        </div>
      )}
    </Fold>
  );
}
