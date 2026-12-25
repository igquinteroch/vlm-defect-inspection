"use client";

import Link from "next/link";

import type { Inspection } from "@/lib/api/types";
import { boardName, lineName } from "@/lib/format";
import { usePreferences } from "@/lib/preferences";
import { useHeatmap } from "@/lib/use-heatmap";

import { BoardImage } from "./board-image";
import { Report, TechnicalDetails } from "./report";
import { buttonClass } from "./ui";

/** Photo and report of a board of a batch, with the way to its review. */
export function InspectionDetail({ inspection }: { inspection: Inspection }) {
  const { t } = usePreferences();
  const { inspection: i, generating, failed, retry } = useHeatmap(inspection);
  return (
    <section
      aria-label={`${t("Result of board", "Resultado de la placa")} ${boardName(i)}`}
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold break-all">
          {t("Board", "Placa")} {boardName(i)}{" "}
          <span className="font-normal text-ink-2">{lineName(i.product_line_id)}</span>
        </h2>
        {i.review_status !== "not_required" && (
          <Link href={`/operations/review/${i.id}`} className={buttonClass("secondary")}>
            {i.review_status === "pending"
              ? t("Review this board", "Revisar esta placa")
              : t("See the operator's decision", "Ver la decisión del operador")}
          </Link>
        )}
      </div>
      <Report inspection={i} />
      <BoardImage
        key={i.id}
        inspection={i}
        generating={generating}
        onRetry={failed ? retry : undefined}
      />
      <TechnicalDetails inspection={i} />
    </section>
  );
}
