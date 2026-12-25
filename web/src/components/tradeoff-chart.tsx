"use client";

import { useState } from "react";

import { formatPercent } from "@/lib/format";
import { usePreferences } from "@/lib/preferences";

import { Tooltip, useWidth } from "./chart-parts";

export type TradeoffPoint = { name: string; recall: number; falseAlarms: number };

const HEIGHT = 320;
const PAD = { top: 34, right: 20, bottom: 46, left: 52 };
const X = { max: 0.4, ticks: [0, 0.1, 0.2, 0.3, 0.4] };
const Y = { min: 0.9, max: 1, ticks: [0.9, 0.92, 0.94, 0.96, 0.98, 1] };

/** Recall against false alarms, with the client's two targets. The corner between them is empty. */
export function TradeoffChart({
  points,
  targets,
}: {
  points: TradeoffPoint[];
  targets: { recall: number; false_alarm_rate: number };
}) {
  const { t } = usePreferences();
  const [ref, width] = useWidth<HTMLDivElement>(560);
  const [active, setActive] = useState<TradeoffPoint | null>(null);
  const x = (v: number) => PAD.left + (v / X.max) * (width - PAD.left - PAD.right);
  const y = (v: number) =>
    PAD.top + ((Y.max - v) / (Y.max - Y.min)) * (HEIGHT - PAD.top - PAD.bottom);
  const describe = (p: TradeoffPoint) =>
    `${p.name}: ${t("defects caught", "defectos detectados")} ${formatPercent(p.recall)}, ${t("false alarms", "falsas alarmas")} ${formatPercent(p.falseAlarms)}`;
  const summary = points.map((p) => describe(p)).join("; ");

  return (
    <div ref={ref} className="relative">
      <svg
        width={width}
        height={HEIGHT}
        role="group"
        aria-label={`${t("Defects caught against false alarms", "Defectos detectados contra falsas alarmas")}. ${summary}`}
        className="block"
      >
        <rect
          x={x(0)}
          y={y(1)}
          width={x(targets.false_alarm_rate) - x(0)}
          height={y(targets.recall) - y(1)}
          fill="var(--color-ok-bg)"
        />
        {Y.ticks.map((v) => (
          <g key={v}>
            <line
              x1={x(0)}
              x2={x(X.max)}
              y1={y(v)}
              y2={y(v)}
              stroke={v === Y.min ? "var(--color-rule-strong)" : "var(--color-grid)"}
            />
            <text
              x={PAD.left - 10}
              y={y(v) + 4}
              textAnchor="end"
              className="fill-ink-2 text-xs tabular-nums"
            >
              {formatPercent(v, 0)}
            </text>
          </g>
        ))}
        {X.ticks.map((v) => (
          <text
            key={v}
            x={x(v)}
            y={HEIGHT - PAD.bottom + 18}
            textAnchor="middle"
            className="fill-ink-2 text-xs tabular-nums"
          >
            {formatPercent(v, 0)}
          </text>
        ))}
        <text x={x(X.max)} y={HEIGHT - 6} textAnchor="end" className="fill-ink-2 text-xs">
          {t(
            "Good boards stopped by mistake (false alarms)",
            "Placas buenas detenidas por error (falsas alarmas)",
          )}
        </text>
        <text x={4} y={12} className="fill-ink-2 text-xs">
          {t("Defects caught (recall)", "Defectos detectados (recall)")}
        </text>
        <g stroke="var(--color-ink-2)" strokeWidth="1.5" strokeDasharray="6 4">
          <line x1={x(0)} x2={x(X.max)} y1={y(targets.recall)} y2={y(targets.recall)} />
          <line
            x1={x(targets.false_alarm_rate)}
            x2={x(targets.false_alarm_rate)}
            y1={y(1)}
            y2={y(Y.min)}
          />
        </g>
        <text
          x={x(X.max)}
          y={y(targets.recall) - 6}
          textAnchor="end"
          className="fill-ink-2 text-xs"
        >
          {t("Target: at least", "Meta: al menos")} {formatPercent(targets.recall, 0)}
        </text>
        <text x={x(targets.false_alarm_rate) + 6} y={y(0.9) - 8} className="fill-ink-2 text-xs">
          {t("Target: at most", "Meta: máximo")} {formatPercent(targets.false_alarm_rate, 0)}
        </text>
        {points.map((p) => {
          const left = p.falseAlarms > 0.3;
          // Next to the target line a label would cross it, so it goes past the line with a leader.
          const past = p.falseAlarms < targets.false_alarm_rate;
          const labelX = past
            ? x(targets.false_alarm_rate) + 14
            : x(p.falseAlarms) + (left ? -12 : 12);
          return (
            <g
              key={p.name}
              tabIndex={0}
              role="img"
              aria-label={describe(p)}
              onPointerEnter={() => setActive(p)}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(p)}
              onBlur={() => setActive(null)}
            >
              {past && (
                <line
                  x1={x(p.falseAlarms)}
                  x2={labelX - 4}
                  y1={y(p.recall)}
                  y2={y(p.recall)}
                  stroke="var(--color-series-1)"
                />
              )}
              <circle cx={x(p.falseAlarms)} cy={y(p.recall)} r="16" fill="transparent" />
              <circle
                cx={x(p.falseAlarms)}
                cy={y(p.recall)}
                r={active === p ? 7 : 6}
                fill="var(--color-series-1)"
                stroke="var(--color-sheet)"
                strokeWidth="2"
              />
              <text
                x={labelX}
                y={y(p.recall) + 4}
                textAnchor={left ? "end" : "start"}
                className="fill-ink text-xs font-medium"
                stroke="var(--color-sheet)"
                strokeWidth="3"
                paintOrder="stroke"
              >
                {p.name}
              </text>
            </g>
          );
        })}
      </svg>
      {active && (
        <Tooltip x={x(active.falseAlarms)} width={width} title={active.name}>
          <p>
            <strong className="font-semibold">{formatPercent(active.recall)}</strong>{" "}
            <span className="text-ink-2">{t("defects caught", "defectos detectados")}</span>
          </p>
          <p>
            <strong className="font-semibold">{formatPercent(active.falseAlarms)}</strong>{" "}
            <span className="text-ink-2">{t("false alarms", "falsas alarmas")}</span>
          </p>
        </Tooltip>
      )}
    </div>
  );
}
