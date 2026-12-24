import { CircleCheck, CircleHelp, CircleX, Unplug } from "lucide-react";

import type { Inspection } from "@/lib/api/types";

const LOOK = {
  ok: { label: "OK", icon: CircleCheck, className: "border-ok/40 bg-ok-bg text-ok" },
  defect: {
    label: "Defect",
    icon: CircleX,
    className: "border-defect/40 bg-defect-bg text-defect",
  },
  uncertain: {
    label: "Uncertain",
    icon: CircleHelp,
    className: "border-uncertain/40 bg-uncertain-bg text-uncertain",
  },
  failed: {
    label: "No result",
    icon: Unplug,
    className: "border-failed/40 bg-failed-bg text-failed",
  },
};

export function VerdictBadge({
  verdict,
  size = "md",
}: {
  verdict: Inspection["verdict"];
  size?: "md" | "lg";
}) {
  const { label, icon: Icon, className } = LOOK[verdict ?? "failed"];
  const scale =
    size === "lg" ? "px-3 py-1.5 text-lg [&_svg]:size-5" : "px-2 py-0.5 text-sm [&_svg]:size-4";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm border font-medium whitespace-nowrap ${scale} ${className}`}
    >
      <Icon aria-hidden="true" />
      {label}
    </span>
  );
}
