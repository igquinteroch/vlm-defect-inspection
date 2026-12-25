"use client";

import Link from "next/link";

import type { Inspection } from "@/lib/api/types";
import { boardName, lineName } from "@/lib/format";
import { useHeatmap } from "@/lib/use-heatmap";

import { BoardImage } from "./board-image";
import { Report, TechnicalDetails } from "./report";
import { buttonClass } from "./ui";

/** Photo and report of a board of a batch, with the way to its review. */
export function InspectionDetail({ inspection }: { inspection: Inspection }) {
  const { inspection: i, generating, failed, retry } = useHeatmap(inspection);
  return (
    <section aria-label={`Result of board ${boardName(i)}`} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold break-all">
          Board {boardName(i)}{" "}
          <span className="font-normal text-ink-2">{lineName(i.product_line_id)}</span>
        </h2>
        {i.review_status !== "not_required" && (
          <Link href={`/operations/review/${i.id}`} className={buttonClass("secondary")}>
            {i.review_status === "pending" ? "Review this board" : "See the operator's decision"}
          </Link>
        )}
      </div>
      <BoardImage
        key={i.id}
        inspection={i}
        generating={generating}
        onRetry={failed ? retry : undefined}
      />
      <Report inspection={i} />
      <TechnicalDetails inspection={i} />
    </section>
  );
}
