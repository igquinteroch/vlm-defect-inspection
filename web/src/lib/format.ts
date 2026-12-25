import type { Inspection } from "./api/types";

const PLANT_TIMEZONE = "America/Mexico_City";

const dateTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: PLANT_TIMEZONE,
});
const dayOnly = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

/** In the plant's time zone, whatever the visitor's is. */
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
/** For dates without a time, such as the start of a week. */
export const formatDay = (date: string) => dayOnly.format(new Date(`${date}T00:00:00Z`));

export const formatCount = (value: number) => value.toLocaleString("en-US");
export const formatPercent = (value: number | null | undefined, digits = 1) =>
  value == null ? "–" : `${(value * 100).toFixed(digits)}%`;
export const formatCost = (value: number | null | undefined, digits = 4) =>
  value == null ? "–" : `$${value.toFixed(digits)}`;
export const formatSeconds = (ms: number | null) =>
  ms == null ? "–" : `${(ms / 1000).toFixed(1)} s`;

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const lineName = (id: string) => id.toUpperCase();

export const MODEL_NAMES: Record<string, string> = {
  "claude-sonnet-5-6": "Claude Sonnet 5.6",
  "claude-opus-5-6": "Claude Opus 5.6",
};

/** The four evaluated modes in plain words. The tables also give the name used in the code. */
export const MODE_LABELS: Record<string, string> = {
  patchcore_only: "PatchCore alone",
  vlm_only: "Claude alone",
  vlm_fewshot: "Claude with examples",
  hybrid: "PatchCore, then Claude",
};

/**
 * Demo boards are named after their file in VisA, whose folder says if the board is good or bad.
 * That would give the answer away to the reviewer, so they get a short code instead.
 */
export function boardName(i: Pick<Inspection, "board_ref" | "id" | "source">): string {
  return i.source !== "demo" && i.board_ref ? i.board_ref : i.id.slice(0, 6).toUpperCase();
}
