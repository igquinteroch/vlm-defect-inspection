"use client";

export type ApproachBar = { name: string; value: number; highlighted: boolean };

/**
 * One bar per approach, with its number beside it. It is a list for screen readers, so it needs no
 * table: every value is already text. The approach the app uses is the coloured one, and in bold.
 */
export function ApproachBars({ bars }: { bars: ApproachBar[] }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <ul className="space-y-3">
      {bars.map(({ name, value, highlighted }) => (
        <li key={name} className={highlighted ? "font-semibold" : undefined}>
          <span className="block text-sm">{name}</span>
          <span className="mt-0.5 flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`h-5 rounded-r-[4px] ${highlighted ? "bg-action" : "bg-rule-strong"}`}
              style={{ width: `${(value / max) * 88}%` }}
            />
            <span className="tabular-nums">{value}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
