"use client";

import { Download, Play } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { ResultCard } from "@/components/result-card";
import { Button } from "@/components/ui";
import { useDataMode } from "@/lib/data-mode";
import { lineName } from "@/lib/format";
import { usePreferences } from "@/lib/preferences";
import { type Sample, samples } from "@/lib/samples";
import { useLiveRuns } from "@/lib/use-live-runs";

import { LiveCounter, RunProgress } from "./live-status";
import { ResultView } from "./result-view";
import { UploadPhoto } from "./upload";

const link = "text-action underline underline-offset-2";

async function originalPhoto(sample: Sample): Promise<File> {
  const response = await fetch(sample.original);
  if (!response.ok) throw new Error("The sample photo could not be loaded.");
  return new File([await response.blob()], `${sample.name}.jpg`, { type: "image/jpeg" });
}

function Gallery({ value, onChange }: { value: Sample; onChange: (sample: Sample) => void }) {
  const { t } = usePreferences();
  return (
    <div
      role="group"
      aria-label={t("Sample boards", "Placas de muestra")}
      className="grid grid-cols-4 gap-2 lg:grid-cols-3"
    >
      {samples.map((sample, i) => (
        <button
          key={sample.name}
          type="button"
          aria-pressed={sample === value}
          aria-label={`${t("Board", "Placa")} ${i + 1}, ${lineName(sample.product_line_id)}`}
          onClick={() => onChange(sample)}
          className="overflow-hidden rounded-md border-2 border-transparent bg-sheet text-left shadow-[0_0_0_1px_var(--color-rule)] hover:shadow-[0_0_0_1px_var(--color-ink-2)] aria-pressed:border-action aria-pressed:shadow-none"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={sample.thumb_url} alt="" className="aspect-[4/3] w-full object-cover" />
          <span className="block px-1.5 py-0.5 text-xs text-ink-2 sm:text-sm">
            {t("Board", "Placa")} {i + 1}
          </span>
        </button>
      ))}
    </div>
  );
}

export function TryScreen() {
  const { t } = usePreferences();
  const { backend, access, prepare } = useDataMode();
  const [sample, setSample] = useState<Sample>(samples[0]!);
  const live = useLiveRuns();
  const result = useRef<HTMLDivElement>(null);
  const run = live.runs[sample.name];
  const fresh = run?.inspection;
  const off = backend === "offline" || access?.remaining_today === 0;

  const choose = (next: Sample) => {
    setSample(next);
    prepare();
    // On a phone the result is below the gallery.
    if (window.innerWidth < 1024) result.current?.scrollIntoView();
  };

  const tryLive = (
    <div className="space-y-3">
      {run && <RunProgress run={run} />}
      {!fresh && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button
            disabled={live.busy || off}
            onClick={() =>
              void live.start(sample.name, sample.product_line_id, () => originalPhoto(sample))
            }
          >
            <Play className="size-4" aria-hidden="true" />
            {t("Run it live", "Probar en vivo")}
          </Button>
          <LiveCounter />
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="max-w-3xl text-[1.625rem] leading-tight font-semibold sm:text-[2rem]">
          {t(
            "AI inspects a circuit board photo and tells you what's wrong and where",
            "La IA inspecciona la foto de una placa electrónica y te dice qué está mal y dónde",
          )}
        </h1>
        <p className="mt-2 text-lg text-ink-2">
          {t("Pick a board to see what it found.", "Elige una placa para ver qué encontró.")}
        </p>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div>
          <Gallery value={sample} onChange={choose} />
          <p className="mt-3 text-sm text-ink-2">
            {t(
              "These boards show more mistakes than usual, on purpose.",
              "Estas placas muestran más errores de lo normal, a propósito.",
            )}{" "}
            <Link href="/evaluation" className={link}>
              {t("See the real numbers", "Ver los números reales")}
            </Link>
          </p>
          <p className="mt-2 text-sm">
            <a href="/samples.zip" download="sample-boards.zip" className={link}>
              <Download className="mr-1 inline size-3.5" aria-hidden="true" />
              {t("Download the photos", "Descargar las fotos")}
            </a>
          </p>
        </div>
        <div ref={result} className="scroll-mt-6">
          {fresh ? (
            <ResultView
              key={fresh.id}
              title={t("Live result, just now", "Resultado en vivo, de este momento")}
              inspection={fresh}
              trueTypes={sample.true_types}
              after={
                <ResultCard
                  title={t("Stored result, for comparison", "Resultado guardado, para comparar")}
                  inspection={sample.inspection}
                  trueTypes={sample.true_types}
                >
                  <div className="border-t px-4 py-3">
                    <LiveCounter />
                  </div>
                </ResultCard>
              }
            />
          ) : (
            <ResultView
              key={sample.name}
              title={t("Stored result from the evaluation", "Resultado guardado de la evaluación")}
              inspection={sample.inspection}
              trueTypes={sample.true_types}
              after={tryLive}
            />
          )}
        </div>
      </div>

      <UploadPhoto live={live} />
    </div>
  );
}
