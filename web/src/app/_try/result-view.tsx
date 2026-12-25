"use client";

import type { ReactNode } from "react";

import { BoardImage } from "@/components/board-image";
import { TechnicalDetails } from "@/components/report";
import { ResultCard } from "@/components/result-card";
import type { Inspection } from "@/lib/api/types";
import { useHeatmap } from "@/lib/use-heatmap";

/** Photo, heatmap and verdict together. The heatmap can arrive after the rest. */
export function ResultView({
  title,
  inspection,
  trueTypes,

  after,
}: {
  title: string;
  inspection: Inspection;
  trueTypes?: string[];

  after?: ReactNode;
}) {
  const { inspection: i, generating, failed, retry } = useHeatmap(inspection);
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <BoardImage
        key={i.id}
        inspection={i}
        generating={generating}
        onRetry={failed ? retry : undefined}
      />
      <div className="space-y-4">
        <ResultCard title={title} inspection={i} trueTypes={trueTypes} languageNote />
        {after}
        <TechnicalDetails inspection={i} />
      </div>
    </div>
  );
}
