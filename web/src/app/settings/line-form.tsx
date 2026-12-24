"use client";

import { Plus, Trash2 } from "lucide-react";
import { type FormEvent, useId, useState } from "react";

import { Button, inputClass, Notice, Sheet } from "@/components/ui";
import { updateLine } from "@/lib/api/live";
import type { ProductLine } from "@/lib/api/types";
import { MODEL_NAMES } from "@/lib/format";

const MODES = [
  {
    id: "vlm_fewshot",
    name: "Compare with good boards",
    text: "Claude sees every board next to the reference photos. Misses the fewest defects; sends more good boards to review.",
  },
  {
    id: "hybrid",
    name: "Filter first",
    text: "PatchCore passes the boards that look normal and Claude sees the rest. Fewer false alarms and lower cost; misses more defects.",
  },
] as const;

type Row = { key: number; id: string; description: string };

export function LineForm({
  line,
  readOnly,
  onSaved,
}: {
  line: ProductLine;
  readOnly: boolean;
  onSaved: (line: ProductLine) => void;
}) {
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
          defect_types: types.map((t) => ({ id: t.id.trim(), description: t.description.trim() })),
        }),
      );
    } catch (reason) {
      setState({ error: (reason as Error).message });
    }
  }

  return (
    <form onSubmit={save}>
      <fieldset disabled={readOnly || state.saving} className="min-w-0 space-y-6">
        <legend className="sr-only">Configuration of {line.name}</legend>
        <Sheet
          title="Inspection mode"
          note={`Model: ${MODEL_NAMES[line.vlm_model] ?? line.vlm_model}`}
        >
          <div className="grid gap-3 md:grid-cols-2">
            {MODES.map((m) => (
              <label
                key={m.id}
                className="flex gap-3 rounded-md border border-rule-strong p-4 has-checked:border-action has-checked:bg-ok-bg has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#1b64be]"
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
            <label htmlFor={`${id}-threshold`} className="mb-1.5 block font-medium">
              PatchCore threshold
            </label>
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
              From 0 to 1. Boards that score at or above it go to Claude, so a lower value misses
              fewer defects and costs more. Only the <span className="font-mono">hybrid</span> mode
              uses it.
            </p>
          </div>
        </Sheet>

        <Sheet
          title="Defect catalog"
          note='Claude reads these descriptions to name the defect. "Other" is always available.'
        >
          <ul className="divide-y">
            {types.map((t, i) => (
              <li
                key={t.key}
                className={`grid gap-2 py-3 first:pt-0 last:pb-0 sm:gap-3 ${readOnly ? "sm:grid-cols-[10rem_minmax(0,1fr)]" : "sm:grid-cols-[10rem_minmax(0,1fr)_auto]"}`}
              >
                <input
                  aria-label={`Id of defect type ${i + 1}`}
                  required
                  maxLength={50}
                  pattern="[a-z0-9][a-z0-9 _\-]*"
                  title="Lowercase letters, numbers, spaces, - and _"
                  value={t.id}
                  onChange={(e) => edit(t.key, { id: e.target.value })}
                  className={`${inputClass} font-mono text-sm`}
                />
                <textarea
                  aria-label={`Description of defect type ${i + 1}`}
                  required
                  rows={2}
                  maxLength={2000}
                  value={t.description}
                  onChange={(e) => edit(t.key, { description: e.target.value })}
                  className={`${inputClass} disabled:resize-none`}
                />
                {!readOnly && (
                  <button
                    type="button"
                    aria-label={`Remove ${t.id || "this defect type"}`}
                    onClick={() => setTypes((all) => all.filter((x) => x.key !== t.key))}
                    className="grid size-11 place-items-center rounded-md text-defect hover:bg-defect-bg"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!readOnly && (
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
              Add a defect type
            </Button>
          )}
        </Sheet>

        {!readOnly && (
          <div className="space-y-3">
            {state.error && <Notice tone="error" title={state.error} />}
            <Button type="submit">{state.saving ? "Saving…" : "Save changes"}</Button>
          </div>
        )}
      </fieldset>
    </form>
  );
}
