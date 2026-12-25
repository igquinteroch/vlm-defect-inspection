"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { usePreferences } from "@/lib/preferences";

/** The width of the element, so text in a chart keeps its size on any screen. */
export function useWidth<T extends HTMLElement>(initial: number) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(240, Math.floor(entry.contentRect.width)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export function Tooltip({
  x,
  width,
  title,
  children,
}: {
  x: number;
  width: number;
  title: string;
  children: ReactNode;
}) {
  const side = x > width / 2 ? { right: width - x + 12 } : { left: x + 12 };
  return (
    <div
      style={side}
      className="pointer-events-none absolute top-1 z-10 w-max max-w-56 rounded-md border border-rule-strong bg-sheet px-3 py-2 text-sm shadow-md"
    >
      <p className="text-ink-2">{title}</p>
      {children}
    </div>
  );
}

export function DataTable({ children }: { children: ReactNode }) {
  const { t } = usePreferences();
  return (
    <details className="mt-4 border-t pt-3 text-sm">
      <summary className="w-fit text-action underline underline-offset-2">
        {t("Show as a table", "Ver como tabla")}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

export function Legend({ items }: { items: { name: string; color: string }[] }) {
  return (
    <ul className="mb-4 flex flex-wrap gap-x-5 gap-y-1 text-sm">
      {items.map(({ name, color }) => (
        <li key={name} className="flex items-center gap-2">
          <span className="size-3 rounded-sm" style={{ background: color }} aria-hidden="true" />
          {name}
        </li>
      ))}
    </ul>
  );
}

/** Round steps that cover the highest value. */
export function ticks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough) ?? rough;
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => i * step);
}
