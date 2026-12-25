"use client";

import { type ReactNode, useState } from "react";

import type { Inspection } from "./api/types";
import { usePreferences } from "./preferences";

type Language = "en" | "es";

/**
 * What the model wrote, in the visitor's language when there is a translation: stored reports have
 * one (scripts/translate_reports.py), live ones do not. See docs/decisions.md #39.
 */
export function reportText(i: Inspection, language: Language) {
  const spanish = language === "es" ? i.report_es : undefined;
  return {
    description: spanish?.description ?? i.description,
    location: spanish ? spanish.location : i.location,
    lang: (spanish ? "es" : "en") as Language,
  };
}

/** The texts of one or several reports, and the line that says where the Spanish comes from. */
export function useReportText(reports: Inspection[]) {
  const { lang } = usePreferences();
  const [original, setOriginal] = useState(false);
  const read = (i: Inspection) => reportText(i, original ? "en" : lang);

  let note: ReactNode = null;
  if (lang === "es" && reports.some((i) => i.report_es)) {
    note = (
      <>
        {original
          ? "Reporte original en inglés."
          : "Traducción automática del reporte original en inglés."}{" "}
        <button
          type="button"
          onClick={() => setOriginal(!original)}
          className="text-action underline underline-offset-2"
        >
          {original ? "Ver la traducción" : "Ver el original"}
        </button>
      </>
    );
  } else if (lang === "es" && reports.some((i) => i.description)) {
    note =
      "El modelo escribe sus reportes en inglés: así se evaluó y sus instrucciones no se cambian.";
  }
  return { read, note };
}
