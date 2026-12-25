import type { Inspection } from "./api/types";
import type { Lang, T } from "./preferences";

const PLANT_TIMEZONE = "America/Mexico_City";
const LOCALE: Record<Lang, string> = { en: "en-US", es: "es-MX" };

const formats = (options: Intl.DateTimeFormatOptions) => ({
  en: new Intl.DateTimeFormat(LOCALE.en, options),
  es: new Intl.DateTimeFormat(LOCALE.es, options),
});
const dateTime = formats({ dateStyle: "medium", timeStyle: "short", timeZone: PLANT_TIMEZONE });
const dayOnly = formats({ month: "short", day: "numeric", timeZone: "UTC" });

/** In the plant's time zone, whatever the visitor's is. */
export const formatDateTime = (iso: string, lang: Lang) => dateTime[lang].format(new Date(iso));
/** For dates without a time, such as the start of a week. */
export const formatDay = (date: string, lang: Lang) =>
  dayOnly[lang].format(new Date(`${date}T00:00:00Z`));

// Mexico writes numbers as the United States does, so these are the same in both languages.
export const formatCount = (value: number) => value.toLocaleString("en-US");
export const formatPercent = (value: number | null | undefined, digits = 1) =>
  value == null ? "–" : `${(value * 100).toFixed(digits)}%`;
export const formatCost = (value: number | null | undefined, digits = 4) =>
  value == null ? "–" : `$${value.toFixed(digits)}`;
export const formatSeconds = (ms: number | null) =>
  ms == null ? "–" : `${(ms / 1000).toFixed(1)} s`;

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const lineName = (id: string) => id.toUpperCase();

/** Defect types are ids of the catalog, too short on their own. Those added in Settings stay as they are. */
const TYPES: Record<string, [string, string]> = {
  bent: ["bent part", "pieza doblada"],
  melt: ["excess solder", "exceso de soldadura"],
  scratch: ["scratch", "rayón"],
  missing: ["missing part", "pieza faltante"],
  burnt: ["burnt area", "zona quemada"],
  damage: ["damaged part", "pieza dañada"],
  extra: ["foreign object", "objeto extraño"],
  "wrong place": ["misplaced part", "pieza mal colocada"],
  dirt: ["dirt", "suciedad"],
  other: ["other defect", "otro defecto"],
};
export const typeName = (id: string, t: T) => t(...(TYPES[id] ?? [id, id]));

const SEVERITY_ES: Record<string, string> = {
  none: "ninguna",
  low: "baja",
  medium: "media",
  high: "alta",
};
export const severityName = (id: string, t: T) => t(id, SEVERITY_ES[id] ?? id);

export const MODEL_NAMES: Record<string, string> = {
  "claude-sonnet-5-6": "Claude Sonnet 5.6",
  "claude-opus-5-6": "Claude Opus 5.6",
};

/** The four evaluated modes in plain words. The tables also give the name used in the code. */
export function modeLabel(mode: string, t: T): string {
  const labels: Record<string, string> = {
    patchcore_only: t("PatchCore alone", "Solo PatchCore"),
    vlm_only: t("Claude alone", "Solo Claude"),
    vlm_fewshot: t("Claude with examples", "Claude con ejemplos"),
    hybrid: t("PatchCore, then Claude", "PatchCore y luego Claude"),
  };
  return labels[mode] ?? mode;
}

/**
 * Demo boards are named after their file in VisA, whose folder says if the board is good or bad.
 * That would give the answer away to the reviewer, so they get a short code instead.
 */
export function boardName(i: Pick<Inspection, "board_ref" | "id" | "source">): string {
  return i.source !== "demo" && i.board_ref ? i.board_ref : i.id.slice(0, 6).toUpperCase();
}
