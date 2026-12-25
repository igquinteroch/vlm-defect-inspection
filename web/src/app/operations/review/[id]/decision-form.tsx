"use client";

import { type FormEvent, useId, useState } from "react";

import { Button, inputClass, Notice } from "@/components/ui";
import type { Inspection, ProductLine } from "@/lib/api/types";
import { catalogText } from "@/lib/catalog-es";
import { useDataMode } from "@/lib/data-mode";
import { errorText } from "@/lib/errors";
import { capitalize, typeName } from "@/lib/format";
import { usePreferences } from "@/lib/preferences";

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
  const { t } = usePreferences();
  const { mode, source } = useDataMode();
  const id = useId();
  // No verdict is chosen beforehand: the operator has to look at the board first.
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const suggested = defectTypes.some((t) => t.id === inspection.defect_type)
    ? inspection.defect_type
    : "";
  const [type, setType] = useState(suggested ?? "");
  const [operator, setOperator] = useState(mode === "demo" ? t("Demo visitor", "Visitante") : "");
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
        {t("Your decision", "Tu decisión")}
      </h2>
      <div className="space-y-4 p-4">
        <fieldset>
          <legend className="mb-1.5 font-medium">
            {t("What does the board have?", "¿Qué tiene la placa?")}
          </legend>
          <div className="grid grid-cols-2 gap-3">
            {(["defect", "ok"] as const).map((value) => (
              <label
                key={value}
                className={`flex min-h-12 items-center gap-2.5 rounded-md border border-rule-strong px-3.5 font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus ${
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
                {value === "defect" ? t("A defect", "Un defecto") : t("It is OK", "Está bien")}
              </label>
            ))}
          </div>
        </fieldset>
        {verdict === "defect" && (
          <div>
            <label htmlFor={`${id}-type`} className="mb-1.5 block font-medium">
              {t("Defect type", "Tipo de defecto")}
            </label>
            <select
              id={`${id}-type`}
              required
              value={type}
              onChange={(e) => setType(e.target.value)}
              className={inputClass}
            >
              <option value="" disabled>
                {t("Choose a type", "Elige un tipo")}
              </option>
              {defectTypes.map(({ id: type }) => (
                <option key={type} value={type}>
                  {capitalize(typeName(type, t))}
                </option>
              ))}
              <option value="other">{t("Other", "Otro")}</option>
            </select>
            {type && (
              <p className="mt-1 text-sm text-ink-2">
                {type === "other"
                  ? t("Describe it in the comment.", "Descríbelo en el comentario.")
                  : capitalize(
                      catalogText(defectTypes.find((d) => d.id === type)?.description ?? "", t),
                    )}
              </p>
            )}
          </div>
        )}
        <div>
          <label htmlFor={`${id}-comment`} className="mb-1.5 block font-medium">
            {t("Comment", "Comentario")}{" "}
            <span className="font-normal text-ink-2">{t("(optional)", "(opcional)")}</span>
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
            {t("Operator", "Operador")}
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
        {error && <Notice tone="error" title={errorText(error, t)} />}
        <Button type="submit" disabled={saving} className="w-full">
          {saving ? t("Saving…", "Guardando…") : t("Save decision", "Guardar decisión")}
        </Button>
        <p className="text-sm text-ink-2">
          {mode === "demo"
            ? t(
                "In the demo it is saved only in this browser.",
                "En la demo se guarda solo en este navegador.",
              )
            : t("It cannot be changed later.", "No se puede cambiar después.")}
        </p>
      </div>
    </form>
  );
}
