"use client";

import { useState } from "react";

import type { DefectTypeCount } from "@/lib/api/types";
import { capitalize, lineName, typeName } from "@/lib/format";
import { usePreferences } from "@/lib/preferences";

import { DataTable, Legend } from "./chart-parts";
import { tableClass, TableScroll } from "./ui";

const COLORS = [
  "var(--color-series-1)",
  "var(--color-series-2)",
  "var(--color-series-3)",
  "var(--color-series-4)",
];

/** Boards by defect type, split by line. A line keeps its colour when the others are filtered out. */
export function DefectTypesChart({
  rows,
  allLines,
  line,
}: {
  rows: DefectTypeCount[];
  allLines: string[];
  line: string | null;
}) {
  const { t } = usePreferences();
  const [active, setActive] = useState<string | null>(null);
  const name = (type: string) => capitalize(typeName(type, t));
  const lines = line ? [line] : allLines;
  // More lines than validated colours: the bars stay whole and the table has the split.
  const split = allLines.length <= COLORS.length;
  const color = (id: string) => (split ? COLORS[allLines.indexOf(id)] : COLORS[0]);

  const count = (type: string, id: string) =>
    rows.find((r) => r.defect_type === type && r.product_line_id === id)?.boards ?? 0;
  const types = [...new Set(rows.map((r) => r.defect_type))]
    .map((type) => ({ type, total: lines.reduce((sum, id) => sum + count(type, id), 0) }))
    .sort((a, b) => b.total - a.total || a.type.localeCompare(b.type));
  const max = Math.max(1, ...types.map((t) => t.total));

  if (types.length === 0)
    return (
      <p className="text-ink-2">
        {t("No defects in this selection.", "No hay defectos en esta selección.")}
      </p>
    );

  return (
    <div>
      {split && lines.length > 1 && (
        <Legend items={lines.map((id) => ({ name: lineName(id), color: color(id) ?? "" }))} />
      )}
      <ul>
        {types.map(({ type, total }) => {
          const parts = lines
            .map((id) => ({ id, boards: count(type, id) }))
            .filter((p) => p.boards > 0);
          const detail = parts.map((p) => `${lineName(p.id)}: ${p.boards}`).join(", ");
          return (
            <li key={type} className="relative">
              <button
                type="button"
                aria-label={`${name(type)}: ${total} ${t("boards", "placas")}. ${detail}`}
                onPointerEnter={() => setActive(type)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(type)}
                onBlur={() => setActive(null)}
                className="grid w-full grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-3 py-1.5 text-left hover:bg-well"
              >
                <span className="text-sm">{name(type)}</span>
                <span className="flex items-center gap-2">
                  <span className="flex h-5 gap-0.5" style={{ width: `${(total / max) * 88}%` }}>
                    {(split ? parts : [{ id: "all", boards: total }]).map((p, i, shown) => (
                      <span
                        key={p.id}
                        className={i === shown.length - 1 ? "rounded-r-[4px]" : undefined}
                        style={{ background: split ? color(p.id) : COLORS[0], flex: p.boards }}
                      />
                    ))}
                  </span>
                  <span className="text-sm tabular-nums">{total}</span>
                </span>
              </button>
              {active === type && (
                <div className="pointer-events-none absolute top-full left-28 z-10 rounded-md border border-rule-strong bg-sheet px-3 py-2 text-sm shadow-md">
                  <p className="text-ink-2">{name(type)}</p>
                  {parts.map((p) => (
                    <p key={p.id}>
                      <strong className="font-semibold">{p.boards}</strong>{" "}
                      <span className="text-ink-2">{lineName(p.id)}</span>
                    </p>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <DataTable>
        <TableScroll
          label={t("Defects by type and model of board", "Defectos por tipo y modelo de placa")}
        >
          <table className={tableClass}>
            <thead>
              <tr>
                <th scope="col">{t("Type", "Tipo")}</th>
                {lines.map((id) => (
                  <th key={id} scope="col">
                    {lineName(id)}
                  </th>
                ))}
                {lines.length > 1 && <th scope="col">Total</th>}
              </tr>
            </thead>
            <tbody>
              {types.map(({ type, total }) => (
                <tr key={type}>
                  <th scope="row">{name(type)}</th>
                  {lines.map((id) => (
                    <td key={id}>{count(type, id)}</td>
                  ))}
                  {lines.length > 1 && <td>{total}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </DataTable>
    </div>
  );
}
