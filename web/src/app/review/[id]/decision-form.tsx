"use client";

import { type FormEvent, useId, useState } from "react";

import { Button, inputClass, Notice } from "@/components/ui";
import type { Inspection, ProductLine } from "@/lib/api/types";
import { useDataMode } from "@/lib/data-mode";
import { capitalize } from "@/lib/format";

type Verdict = "ok" | "defect";

export function DecisionForm({
  inspection,
  defectTypes,
  onSaved,
}: {
  inspection: Inspection;
  defectTypes: ProductLine["defect_types"];
  onSaved: (inspection: Inspection) => void;
}) {
  const { mode, source } = useDataMode();
  const id = useId();
  // No verdict is chosen beforehand: the operator has to look at the board first.
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const suggested = defectTypes.some((t) => t.id === inspection.defect_type)
    ? inspection.defect_type
    : "";
  const [type, setType] = useState(suggested ?? "");
  const [operator, setOperator] = useState(mode === "demo" ? "Demo visitor" : "");
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!verdict) {
      setError("Choose Defect or OK first.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      onSaved(
        await source.review(inspection.id, {
          verdict,
          defect_type: verdict === "defect" ? type : null,
          operator: operator.trim(),
          comment: comment.trim() || null,
        }),
      );
    } catch (reason) {
      setError((reason as Error).message);
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={save}
      aria-labelledby={`${id}-title`}
      className="rounded-md border border-rule-strong bg-sheet"
    >
      <h2 id={`${id}-title`} className="border-b px-4 py-3.5 font-semibold">
        Your decision
      </h2>
      <div className="space-y-4 p-4">
        <fieldset>
          <legend className="mb-1.5 font-medium">What does the board have?</legend>
          <div className="grid grid-cols-2 gap-3">
            {(["defect", "ok"] as const).map((value) => (
              <label
                key={value}
                className={`flex min-h-12 items-center gap-2.5 rounded-md border border-rule-strong px-3.5 font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#1b64be] ${
                  value === "defect"
                    ? "has-checked:border-defect has-checked:bg-defect-bg has-checked:text-defect"
                    : "has-checked:border-ok has-checked:bg-ok-bg has-checked:text-ok"
                }`}
              >
                <input
                  type="radio"
                  name="verdict"
                  value={value}
                  checked={verdict === value}
                  onChange={() => setVerdict(value)}
                  className="size-4 accent-current"
                />
                {value === "defect" ? "A defect" : "It is OK"}
              </label>
            ))}
          </div>
        </fieldset>
        {verdict === "defect" && (
          <div>
            <label htmlFor={`${id}-type`} className="mb-1.5 block font-medium">
              Defect type
            </label>
            <select
              id={`${id}-type`}
              required
              value={type}
              onChange={(e) => setType(e.target.value)}
              className={inputClass}
            >
              <option value="" disabled>
                Choose a type
              </option>
              {defectTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {capitalize(t.id)}
                </option>
              ))}
              <option value="other">Other</option>
            </select>
            {type && (
              <p className="mt-1 text-sm text-ink-2">
                {capitalize(
                  defectTypes.find((t) => t.id === type)?.description ??
                    "Describe it in the comment.",
                )}
              </p>
            )}
          </div>
        )}
        <div>
          <label htmlFor={`${id}-comment`} className="mb-1.5 block font-medium">
            Comment <span className="font-normal text-ink-2">(optional)</span>
          </label>
          <textarea
            id={`${id}-comment`}
            rows={2}
            maxLength={2000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor={`${id}-operator`} className="mb-1.5 block font-medium">
            Operator
          </label>
          <input
            id={`${id}-operator`}
            required
            pattern=".*\S.*"
            maxLength={100}
            value={operator}
            onChange={(e) => setOperator(e.target.value)}
            className={inputClass}
          />
        </div>
        {error && <Notice tone="error" title={error} />}
        <Button type="submit" disabled={saving} className="w-full">
          {saving ? "Saving…" : "Save decision"}
        </Button>
        <p className="text-sm text-ink-2">
          {mode === "demo"
            ? "In the demo it is saved only in this browser."
            : "It cannot be changed later."}
        </p>
      </div>
    </form>
  );
}
