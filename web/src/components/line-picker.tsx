"use client";

import { ToggleGroup } from "radix-ui";

import { lineName } from "@/lib/format";
import { usePreferences } from "@/lib/preferences";

/** Product line filter. `null` stands for all lines, offered only when `all` is set. */
export function LinePicker({
  lines,
  value,
  onChange,
  all = false,
  disabled = false,
}: {
  lines: string[];
  value: string | null;
  onChange: (line: string | null) => void;
  all?: boolean;
  disabled?: boolean;
}) {
  const { t } = usePreferences();
  const options = [...(all ? ["all"] : []), ...lines];
  return (
    <ToggleGroup.Root
      type="single"
      aria-label={t("Product line", "Línea de producto")}
      value={value ?? "all"}
      disabled={disabled}
      onValueChange={(next) => next && onChange(next === "all" ? null : next)}
      className="inline-flex max-w-full flex-wrap overflow-hidden rounded-md border border-rule-strong bg-sheet"
    >
      {options.map((line) => (
        <ToggleGroup.Item
          key={line}
          value={line}
          className="min-h-11 border-r px-3.5 last:border-r-0 hover:bg-well disabled:opacity-60 data-[state=on]:bg-ink data-[state=on]:text-sheet sm:px-4"
        >
          {line === "all" ? t("All lines", "Todas") : lineName(line)}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
