"use client";

import { useCallback, useState } from "react";

import { AdminAccess } from "@/components/admin-access";
import { LinePicker } from "@/components/line-picker";
import { QueryState } from "@/components/query-state";
import { Notice, PageHeader } from "@/components/ui";
import type { ProductLine } from "@/lib/api/types";
import { useDataMode } from "@/lib/data-mode";
import { useQuery } from "@/lib/use-query";

import { LineForm } from "./line-form";
import { References } from "./references";

export function SettingsScreen() {
  const { mode, source, backend } = useDataMode();
  const query = useQuery(useCallback(() => source.lines(), [source]));
  const [chosen, setChosen] = useState<string | null>(null);
  const [changed, setChanged] = useState<Record<string, ProductLine>>({});

  if (mode === "demo") {
    return (
      <>
        <PageHeader title="Product line settings">
          Inspection mode, threshold, defect catalog and reference photos of each line.
        </PageHeader>
        {backend === "online" ? (
          <AdminAccess title="For administrators">
            Changing a line affects everybody who uses this demo. The current configuration is also
            in How it was evaluated.
          </AdminAccess>
        ) : (
          <p role="status" className="text-ink-2">
            {backend === "offline"
              ? "The live backend is off, and settings need it. Reload the page to try again."
              : "Starting the live backend…"}
          </p>
        )}
      </>
    );
  }

  return (
    <>
      <PageHeader title="Product line settings">
        Inspection mode, threshold, defect catalog and reference photos of each line.
      </PageHeader>
      <QueryState query={query}>
        {(loaded) => {
          const lines = loaded.map((l) => changed[l.id] ?? l);
          const line = lines.find((l) => l.id === chosen) ?? lines[0];
          if (!line) return <p>There are no product lines yet.</p>;
          const onChange = (next: ProductLine) =>
            setChanged((all) => ({ ...all, [next.id]: next }));
          return (
            <div className="space-y-6">
              <LinePicker lines={lines.map((l) => l.id)} value={line.id} onChange={setChosen} />
              <Notice title="Changes apply to the next inspections">
                Past inspections keep the configuration they ran with. The published results
                describe the original configuration, not one you edit here.
              </Notice>
              <LineForm
                key={`${line.id}-${line.updated_at}`}
                line={line}

                onSaved={onChange}
              />
              <References key={line.id} line={line} onChange={onChange} />
            </div>
          );
        }}
      </QueryState>
    </>
  );
}
