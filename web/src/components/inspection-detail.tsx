import Link from "next/link";

import type { Inspection } from "@/lib/api/types";
import { boardName, lineName } from "@/lib/format";

import { BoardImage } from "./board-image";
import { Report, RunDetails } from "./report";
import { buttonClass } from "./ui";

/** Photo and report side by side, with the way to the review when a person has to decide. */
export function InspectionDetail({ inspection: i }: { inspection: Inspection }) {
  return (
    <section aria-label={`Result of board ${boardName(i)}`} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold break-all">
          Board {boardName(i)}{" "}
          <span className="font-normal text-ink-2">{lineName(i.product_line_id)}</span>
        </h2>
        {i.review_status !== "not_required" && (
          <Link href={`/review/${i.id}`} className={buttonClass("secondary")}>
            {i.review_status === "pending" ? "Review this board" : "See the operator's decision"}
          </Link>
        )}
      </div>
      <BoardImage key={i.id} inspection={i} />
      <Report inspection={i} />
      <RunDetails inspection={i} />
    </section>
  );
}
