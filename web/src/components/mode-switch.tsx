"use client";

import { RadioGroup } from "radix-ui";
import { useId } from "react";

import { useDataMode } from "@/lib/data-mode";

/** Demo or live data. Live can only be chosen while the backend answers. */
export function ModeSwitch() {
  const { mode, setMode, backend, checkAgain } = useDataMode();
  const label = useId();
  const status = {
    checking: "Looking for the backend…",
    online: "Backend connected",
    offline: "Live mode offline · showing demo data",
  }[backend];

  return (
    <div className="text-sm text-silk">
      <p id={label} className="mb-2 font-medium">
        Data source
      </p>
      <RadioGroup.Root
        aria-labelledby={label}
        value={mode}
        onValueChange={(value) => setMode(value as "demo" | "live")}
        className="grid grid-cols-2 rounded-md border border-mask-line p-0.5"
      >
        {(["demo", "live"] as const).map((value) => (
          <RadioGroup.Item
            key={value}
            value={value}
            disabled={value === "live" && backend !== "online"}
            className="rounded-sm py-1.5 data-[state=checked]:bg-silk data-[state=checked]:font-medium data-[state=checked]:text-mask-deep disabled:cursor-not-allowed disabled:text-silk-dim"
          >
            {value === "demo" ? "Demo" : "Live"}
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
      <p className="mt-2 text-silk-dim" role="status">
        {status}
      </p>
      {backend === "offline" && (
        <button type="button" onClick={checkAgain} className="mt-1 underline underline-offset-2">
          Check again
        </button>
      )}
    </div>
  );
}
