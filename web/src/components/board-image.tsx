"use client";

import { LoaderCircle } from "lucide-react";
import { Switch } from "radix-ui";
import { useId, useState } from "react";

import type { Inspection } from "@/lib/api/types";
import { boardName, lineName } from "@/lib/format";
import { usePreferences } from "@/lib/preferences";

import { Help } from "./help";

const ZOOMS = [1, 2, 3];

/**
 * The photo with PatchCore's heatmap as a layer that can be switched off. The heatmap is only an aid:
 * the caption says so on screen, because it can disagree with the verdict.
 */
export function BoardImage({
  inspection: i,
  generating = false,
  onRetry,
}: {
  inspection: Inspection;
  /** The heatmap is on its way. */
  generating?: boolean;
  /** Set when the heatmap could not be made. */
  onRetry?: () => void;
}) {
  const { t } = usePreferences();
  const [heatmap, setHeatmap] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [broken, setBroken] = useState(false);
  const switchId = useId();
  const noteId = useId();
  const layer = i.heatmap_url && heatmap ? i.heatmap_url : null;
  // Only in `hybrid` was this region sent to the VLM. In `vlm_fewshot` it would mean nothing.
  const region = i.mode === "hybrid" && layer && size ? i.bbox : null;

  return (
    <figure className="overflow-hidden rounded-md border bg-sheet">
      <div
        className="max-h-[60vh] overflow-auto bg-[#1c2421]"
        tabIndex={0}
        role="region"
        aria-label={t(
          "Board photo. Scroll to move around when it is enlarged.",
          "Foto de la placa. Desplázate para recorrerla cuando está ampliada.",
        )}
      >
        {broken ? (
          <p className="p-10 text-center text-white">
            {t("The photo could not be loaded.", "No se pudo cargar la foto.")}
          </p>
        ) : (
          <div
            className="relative mx-auto"
            // Until the photo arrives its place is kept, so the page does not jump.
            style={{ width: `${zoom * 100}%`, aspectRatio: size ? undefined : "4 / 3" }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- size unknown, and it can come from the API */}
            <img
              src={i.image_url}
              alt={t(
                `Board ${boardName(i)}, line ${lineName(i.product_line_id)}`,
                `Placa ${boardName(i)}, línea ${lineName(i.product_line_id)}`,
              )}
              className="block w-full"
              onLoad={(e) =>
                setSize({
                  width: e.currentTarget.naturalWidth,
                  height: e.currentTarget.naturalHeight,
                })
              }
              onError={() => setBroken(true)}
            />
            {layer && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={layer}
                alt={t(
                  "Heatmap over the photo: red looks very different from a good board, yellow a little",
                  "Mapa de calor sobre la foto: rojo se ve muy distinto de una placa buena, amarillo un poco",
                )}
                className="absolute inset-0 size-full"
              />
            )}
            {region && size && (
              <svg
                viewBox={`0 0 ${size.width} ${size.height}`}
                className="absolute inset-0 size-full"
                role="img"
                aria-label={t("Area the AI looked at closely", "Zona que la IA miró de cerca")}
              >
                <rect
                  x={region.x0}
                  y={region.y0}
                  width={region.x1 - region.x0}
                  height={region.y1 - region.y0}
                  fill="none"
                  stroke="#fff"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            )}
          </div>
        )}
      </div>
      <figcaption className="border-t px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          {i.heatmap_url ? (
            <div className="flex items-center gap-3">
              <Switch.Root
                id={switchId}
                checked={heatmap}
                onCheckedChange={setHeatmap}
                aria-describedby={noteId}
                className="relative h-6 w-11 shrink-0 rounded-full bg-rule-strong data-[state=checked]:bg-action"
              >
                <Switch.Thumb className="block size-5 translate-x-0.5 rounded-full bg-sheet transition-transform data-[state=checked]:translate-x-[1.375rem]" />
              </Switch.Root>
              <label htmlFor={switchId} className="font-medium">
                {t("Heatmap", "Mapa de calor")}
              </label>
              <Help term="heatmap" className="-ml-2" />
            </div>
          ) : (
            <div className="flex items-center gap-1 text-ink-2">
              <p role="status" className="flex items-center gap-2">
                {generating ? (
                  <>
                    <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                    {t("Generating heatmap…", "Generando mapa de calor…")}
                  </>
                ) : onRetry ? (
                  <>
                    {t("The heatmap could not be made.", "No se pudo generar el mapa de calor.")}
                    <button
                      type="button"
                      onClick={onRetry}
                      className="underline underline-offset-2"
                    >
                      {t("Try again", "Reintentar")}
                    </button>
                  </>
                ) : i.heatmap_status === "not_needed" ? (
                  t(
                    "No heatmap: only boards with a possible problem get one.",
                    "Sin mapa de calor: solo se genera si hay un posible problema.",
                  )
                ) : (
                  t("No heatmap for this board.", "Esta placa no tiene mapa de calor.")
                )}
              </p>
              <Help term="heatmap" />
            </div>
          )}
          <div role="group" aria-label="Zoom" className="flex overflow-hidden rounded-md border">
            {ZOOMS.map((level) => (
              <button
                key={level}
                type="button"
                aria-pressed={zoom === level}
                onClick={() => setZoom(level)}
                className="min-h-9 min-w-11 border-r px-2 last:border-r-0 aria-pressed:bg-ink aria-pressed:text-sheet"
              >
                {level}×
              </button>
            ))}
          </div>
        </div>
        {i.heatmap_url && (
          <p id={noteId} className="mt-2.5 text-ink-2">
            <strong className="font-medium text-ink">
              {t("Visual aid only.", "Solo es una ayuda visual.")}
            </strong>{" "}
            {t(
              "It can point to the wrong place, or to nothing on a bad board. It never changes the verdict.",
              "Puede señalar el lugar equivocado, o no señalar nada en una placa mala. Nunca cambia el veredicto.",
            )}
          </p>
        )}
      </figcaption>
    </figure>
  );
}
