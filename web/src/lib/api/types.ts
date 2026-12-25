import type { components } from "./schema";

type Schemas = components["schemas"];

export type Inspection = Schemas["InspectionOut"] & {
  /** Only in the stored data: written next to the original by scripts/translate_reports.py. */
  report_es?: { description: string | null; location: string | null };
};
export type InspectionPage = Schemas["InspectionPage"];
export type ProductLine = Schemas["ProductLineOut"];
export type ProductLineUpdate = Schemas["ProductLineUpdate"];
export type ReviewInput = Schemas["ReviewIn"];
export type Stats = Schemas["StatsOut"];
export type Summary = Schemas["SummaryOut"];
export type DefectTypeCount = Schemas["DefectTypeCount"];
export type Trend = Schemas["TrendOut"];
export type Batch = Schemas["BatchOut"];
export type Access = Schemas["AccessOut"];
export type WarmUp = Schemas["WarmUpOut"];
export type Health = Schemas["Health"];

export type Metrics = { summary: Summary; defect_types: DefectTypeCount[]; trend: Trend };

/** What the screens read. The live API and the static snapshot both implement it. */
export interface DataSource {
  lines(): Promise<ProductLine[]>;
  metrics(line: string | null): Promise<Metrics>;
  csv(line: string | null): Promise<Blob>;
  pending(line: string | null): Promise<InspectionPage>;
  reviewed(line: string | null): Promise<InspectionPage>;
  inspection(id: string): Promise<Inspection>;
  review(id: string, decision: ReviewInput): Promise<Inspection>;
}
