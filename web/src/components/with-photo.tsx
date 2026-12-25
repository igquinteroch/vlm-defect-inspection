import type { ReactNode } from "react";

/**
 * A report with its photo. On a wide screen the photo is on the left; on a small one it comes after
 * the report, so the verdict is the first thing to be seen.
 */
export function WithPhoto({
  report,
  photo,
  children,
}: {
  report: ReactNode;
  photo: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] xl:grid-rows-[auto_1fr] xl:gap-x-6">
      <div className="xl:col-start-2">{report}</div>
      <div className="xl:col-start-1 xl:row-span-2 xl:row-start-1">{photo}</div>
      <div className="space-y-4 xl:col-start-2">{children}</div>
    </div>
  );
}
