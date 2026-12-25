"use client";

import type { ReactNode } from "react";

import { BoardImage } from "@/components/board-image";
import { TechnicalDetails } from "@/components/report";
import { ResultCard } from "@/components/result-card";
import { WithPhoto } from "@/components/with-photo";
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
    <WithPhoto
      report={<ResultCard title={title} inspection={i} trueTypes={trueTypes} />}
      photo={
        <BoardImage
          key={i.id}
          inspection={i}
          generating={generating}
          onRetry={failed ? retry : undefined}
        />
      }
    >
      {after}
      <TechnicalDetails inspection={i} />
    </WithPhoto>
  );
}
