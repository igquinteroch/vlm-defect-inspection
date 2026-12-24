"use client";

import { type KeyboardEvent, type PointerEvent, useState } from "react";

import { formatCost, formatCount, formatPercent } from "@/lib/format";

import { DataTable, ticks, Tooltip, useWidth } from "./chart-parts";
import { tableClass, TableScroll } from "./ui";

export type Series = { name: string; color: string; values: (number | null)[] };

/** How a number reads on the axis, where ticks are round, and in the tooltip and table. */
const FORMATS = {
  percent: { axis: (v: number) => formatPercent(v, 0), value: formatPercent },
  cost: { axis: (v: number) => formatCost(v, 3), value: formatCost },
  count: { axis: formatCount, value: (v: number | null) => (v === null ? "–" : formatCount(v)) },
};

const PLOT_HEIGHT = 250;
const TITLE_HEIGHT = 24;

/** Values over an ordered axis. Hover, touch or use the arrow keys to read a point. */
export function LineChart({
  title,
  labelTitle,
  axisTitle,
  labels,
  series,
  format: formatName,
  range,
}: {
  title: string;
  labelTitle: string;
  /** Title under the horizontal axis, when its labels need one. */
  axisTitle?: string;
  labels: string[];
  series: Series[];
  /** A name and not a function, so server pages can use the chart. */
  format: keyof typeof FORMATS;
  /** Fixed axis, for when starting at zero would hide the differences. */
  range?: { min: number; ticks: number[] };
}) {
  const height = PLOT_HEIGHT + (axisTitle ? TITLE_HEIGHT : 0);
  const pad = { top: 16, bottom: 30 + (axisTitle ? TITLE_HEIGHT : 0), left: 56 };
  const { axis } = FORMATS[formatName];
  const format = (v: number | null) => FORMATS[formatName].value(v);
  const [ref, width] = useWidth<HTMLDivElement>(640);
  const [active, setActive] = useState<number | null>(null);

  const values = series.flatMap((s) => s.values).filter((v) => v !== null);
  const marks = range?.ticks ?? ticks(Math.max(0, ...values));
  const min = range?.min ?? 0;
  const max = marks.at(-1) ?? 1;
  const named = series.length > 1;
  const right = named ? 112 : 24;
  const x = (i: number) =>
    pad.left + (labels.length < 2 ? 0.5 : i / (labels.length - 1)) * (width - pad.left - right);
  const y = (v: number) =>
    pad.top + (1 - (v - min) / (max - min)) * (height - pad.top - pad.bottom);
  const labelWidth = 15 + 7 * Math.max(...labels.map((l) => l.length));
  const every = Math.ceil(
    labels.length / Math.max(2, Math.floor((width - pad.left - right) / labelWidth)),
  );

  const point = (e: PointerEvent<SVGSVGElement>) => {
    const at = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const nearest = labels.reduce(
      (best, _, i) => (Math.abs(x(i) - at) < Math.abs(x(best) - at) ? i : best),
      0,
    );
    setActive(nearest);
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    setActive((i) =>
      Math.min(labels.length - 1, Math.max(0, (i ?? (step > 0 ? -1 : labels.length)) + step)),
    );
  };

  return (
    <div>
      <div ref={ref} className="relative">
        <svg
          width={width}
          height={height}
          tabIndex={0}
          role="img"
          aria-label={`${title}. ${series
            .map(
              (s) =>
                `${named ? `${s.name}: ` : ""}${labels.map((l, i) => `${l} ${format(s.values[i] ?? null)}`).join(", ")}`,
            )
            .join(". ")}`}
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={() => setActive(null)}
          onKeyDown={key}
          onFocus={(e) => e.currentTarget.matches(":focus-visible") && setActive(labels.length - 1)}
          onBlur={() => setActive(null)}
          className="block touch-pan-y"
        >
          {marks.map((v) => (
            <g key={v}>
              <line
                x1={pad.left}
                x2={width - right}
                y1={y(v)}
                y2={y(v)}
                stroke={v === marks[0] ? "var(--color-rule-strong)" : "var(--color-grid)"}
              />
              <text
                x={pad.left - 10}
                y={y(v) + 4}
                textAnchor="end"
                className="fill-ink-2 text-xs tabular-nums"
              >
                {axis(v)}
              </text>
            </g>
          ))}
          {labels.map(
            (label, i) =>
              (labels.length - 1 - i) % every === 0 && (
                <text
                  key={label}
                  x={x(i)}
                  y={height - pad.bottom + 22}
                  textAnchor="middle"
                  className="fill-ink-2 text-xs"
                >
                  {label}
                </text>
              ),
          )}
          {axisTitle && (
            <text
              x={(pad.left + width - right) / 2}
              y={height - 6}
              textAnchor="middle"
              className="fill-ink-2 text-xs"
            >
              {axisTitle}
            </text>
          )}
          {active !== null && (
            <line
              x1={x(active)}
              x2={x(active)}
              y1={pad.top}
              y2={height - pad.bottom}
              stroke="var(--color-rule-strong)"
            />
          )}
          {series.map((s) => {
            const points = s.values.flatMap((v, i) =>
              v === null ? [] : [{ x: x(i), y: y(v), i }],
            );
            const last = points.at(-1);
            return (
              <g key={s.name}>
                <path
                  d={s.values
                    .map((v, i) =>
                      v === null
                        ? ""
                        : `${i && s.values[i - 1] != null ? "L" : "M"}${x(i)},${y(v)}`,
                    )
                    .join("")}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {points
                  .filter((p) => p === last || p.i === active)
                  .map((p) => (
                    <circle
                      key={p.i}
                      cx={p.x}
                      cy={p.y}
                      r="5"
                      fill={s.color}
                      stroke="var(--color-sheet)"
                      strokeWidth="2"
                    />
                  ))}
                {named && last && (
                  <text x={last.x + 12} y={last.y + 4} className="fill-ink text-xs">
                    {s.name}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {active !== null && (
          <Tooltip x={x(active)} width={width} title={`${labelTitle} ${labels[active]}`}>
            {series.map((s) => (
              <p key={s.name} className="flex items-center gap-2">
                {named && (
                  <span className="h-0.5 w-3" style={{ background: s.color }} aria-hidden="true" />
                )}
                <strong className="font-semibold">{format(s.values[active] ?? null)}</strong>
                {named && <span className="text-ink-2">{s.name}</span>}
              </p>
            ))}
          </Tooltip>
        )}
      </div>
      <DataTable>
        <TableScroll label={title}>
          <table className={tableClass}>
            <thead>
              <tr>
                <th scope="col">{labelTitle}</th>
                {series.map((s) => (
                  <th key={s.name} scope="col">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {labels.map((label, i) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  {series.map((s) => (
                    <td key={s.name}>{format(s.values[i] ?? null)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </DataTable>
    </div>
  );
}
