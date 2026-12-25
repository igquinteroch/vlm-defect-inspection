"use client";

import { Plus, Trash2 } from "lucide-react";
import { type FormEvent, useId, useState } from "react";

import { Help } from "@/components/help";
import { Button, inputClass, Notice, Sheet } from "@/components/ui";
import { updateLine } from "@/lib/api/live";
import type { ProductLine } from "@/lib/api/types";
import { errorText } from "@/lib/errors";
import { MODEL_NAMES } from "@/lib/format";
import { type T, usePreferences } from "@/lib/preferences";

const modes = (t: T) =>
  [
    {
      id: "vlm_fewshot",
      name: t("Compare with good boards", "Comparar con placas buenas"),
      text: t(
        "Claude sees every board next to the reference photos. Misses the fewest defects; sends more good boards to review.",
        "Claude ve cada placa junto a las fotos de referencia. Es el que menos defectos deja escapar, y envía más placas buenas a revisión.",
      ),
    },
    {
      id: "hybrid",
      name: t("Filter first", "Filtrar primero"),
      text: t(
        "PatchCore passes the boards that look normal and Claude sees the rest. Fewer false alarms and lower cost; misses more defects.",
        "PatchCore aprueba las placas que se ven normales y Claude ve las demás. Menos falsas alarmas y menor costo, pero deja escapar más defectos.",
      ),
    },
  ] as const;

type Row = { key: number; id: string; description: string };

export function LineForm({
  line,
  onSaved,
}: {
  line: ProductLine;
  onSaved: (line: ProductLine) => void;
}) {
  const { t } = usePreferences();
  const id = useId();
  const [mode, setMode] = useState(line.mode);
  const [threshold, setThreshold] = useState(String(line.anomaly_threshold));
  const [types, setTypes] = useState<Row[]>(line.defect_types.map((t, key) => ({ ...t, key })));
  const [state, setState] = useState<{ saving?: boolean; error?: string }>({});

  const edit = (key: number, change: Partial<Row>) =>
    setTypes((all) => all.map((t) => (t.key === key ? { ...t, ...change } : t)));

  async function save(e: FormEvent) {
    e.preventDefault();
    setState({ saving: true });
    try {
      onSaved(
        await updateLine(line.id, {
          mode,
          anomaly_threshold: Number(threshold),
          defect_types: types.map((d) => ({ id: d.id.trim(), description: d.description.trim() })),
        }),
      );
    } catch (reason) {
      setState({ error: (reason as Error).message });
    }
  }

  return (
    <form onSubmit={save}>
      <fieldset disabled={state.saving} className="min-w-0 space-y-6">
        <legend className="sr-only">
          {t("Configuration of", "Configuración de")} {line.name}
        </legend>
        <Sheet
          title={t("How to inspect", "Cómo inspeccionar")}
          note={`${t("Model:", "Modelo:")} ${MODEL_NAMES[line.vlm_model] ?? line.vlm_model}`}
        >
          <div className="grid gap-3 md:grid-cols-2">
            {modes(t).map((m) => (
              <label
                key={m.id}
                className="flex gap-3 rounded-md border border-rule-strong p-4 has-checked:border-action has-checked:bg-ok-bg has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
              >
                <input
                  type="radio"
                  name="mode"
                  value={m.id}
                  checked={mode === m.id}
                  onChange={() => setMode(m.id)}
                  aria-describedby={`${id}-${m.id}`}
                  className="mt-1 size-4 shrink-0 accent-action"
                />
                <span>
                  <span className="font-medium">{m.name}</span>{" "}
                  <span className="font-mono text-sm text-ink-2">{m.id}</span>
                  <span id={`${id}-${m.id}`} className="mt-0.5 block text-sm text-ink-2">
                    {m.text}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <div className="mt-5 max-w-md">
            <div className="mb-1.5 flex items-center gap-1">
              <label htmlFor={`${id}-threshold`} className="font-medium">
                {t("PatchCore threshold", "Umbral de PatchCore")}
              </label>
              <Help term="threshold" />
            </div>
            <input
              id={`${id}-threshold`}
              type="number"
              required
              min={0}
              max={1}
              step="any"
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
              aria-describedby={`${id}-threshold-note`}
              className={`${inputClass} max-w-32 font-mono`}
            />
            <p id={`${id}-threshold-note`} className="mt-1.5 text-sm text-ink-2">
              {t(
                "From 0 to 1. Boards that score at or above it go to Claude, so a lower value misses fewer defects and costs more. Only used by “Filter first”.",
                "De 0 a 1. Las placas con esa puntuación o más pasan a Claude, así que un valor menor deja escapar menos defectos y cuesta más. Solo lo usa “Filtrar primero”.",
              )}
            </p>
          </div>
        </Sheet>

        <Sheet
          title={t("Defects to look for", "Defectos que se buscan")}
          note={t(
            'Claude reads these descriptions to name the defect. "Other" is always available. Write them in English, like the rest of its instructions.',
            'Claude lee estas descripciones para nombrar el defecto. "Otro" siempre está disponible. Escríbelas en inglés, como el resto de sus instrucciones.',
          )}
        >
          <ul className="divide-y">
            {types.map((d, i) => (
              <li
                key={d.key}
                className={`grid gap-2 py-3 first:pt-0 last:pb-0 sm:gap-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto]`}
              >
                <input
                  aria-label={t(`Id of defect type ${i + 1}`, `Id del tipo de defecto ${i + 1}`)}
                  required
                  maxLength={50}
                  pattern="[a-z0-9][a-z0-9 _\-]*"
                  title={t(
                    "Lowercase letters, numbers, spaces, - and _",
                    "Letras minúsculas, números, espacios, - y _",
                  )}
                  value={d.id}
                  onChange={(e) => edit(d.key, { id: e.target.value })}
                  className={`${inputClass} font-mono text-sm`}
                />
                <textarea
                  aria-label={t(
                    `Description of defect type ${i + 1}`,
                    `Descripción del tipo de defecto ${i + 1}`,
                  )}
                  required
                  rows={2}
                  maxLength={2000}
                  value={d.description}
                  onChange={(e) => edit(d.key, { description: e.target.value })}
                  className={`${inputClass} disabled:resize-none`}
                />
                <button
                  type="button"
                  aria-label={t(
                    `Remove ${d.id || "this defect type"}`,
                    `Quitar ${d.id || "este tipo de defecto"}`,
                  )}
                  onClick={() => setTypes((all) => all.filter((x) => x.key !== d.key))}
                  className="grid size-11 place-items-center rounded-md text-defect hover:bg-defect-bg"
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <Button
            variant="secondary"
            className="mt-4"
            onClick={() =>
              setTypes((all) => [
                ...all,
                { key: Math.max(-1, ...all.map((t) => t.key)) + 1, id: "", description: "" },
              ])
            }
          >
            <Plus className="size-4" aria-hidden="true" />
            {t("Add a defect type", "Agregar un tipo de defecto")}
          </Button>
        </Sheet>

        <div className="space-y-3">
          {state.error && <Notice tone="error" title={errorText(state.error, t)} />}
          <Button type="submit">
            {state.saving ? t("Saving…", "Guardando…") : t("Save changes", "Guardar cambios")}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
