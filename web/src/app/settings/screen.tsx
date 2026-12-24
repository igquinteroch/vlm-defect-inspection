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
  const { mode, source, access } = useDataMode();
  const query = useQuery(useCallback(() => source.lines(), [source]));
  const [chosen, setChosen] = useState<string | null>(null);
  const [changed, setChanged] = useState<Record<string, ProductLine>>({});
  const readOnly = mode === "demo" || !access?.admin;

  return (
    <>
      <PageHeader title="Product line settings">
        Each line has its own inspection mode, threshold, defect catalog and reference photos.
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
              {mode === "live" && access?.admin === false ? (
                <AdminAccess title="Read only for visitors">
                  Changing a line affects everybody who uses this demo, so it needs a token.
                </AdminAccess>
              ) : mode === "demo" ? (
                <Notice title="Read only in the demo">
                  This is the configuration used in the evaluation. Changing it needs the live
                  backend.
                </Notice>
              ) : (
                <Notice title="Changes apply to the next inspections">
                  Past inspections keep the configuration they ran with. The published results
                  describe the original configuration, not one you edit here.
                </Notice>
              )}
              <LineForm
                key={`${line.id}-${line.updated_at}`}
                line={line}
                readOnly={readOnly}
                onSaved={onChange}
              />
              <References key={line.id} line={line} readOnly={readOnly} onChange={onChange} />
            </div>
          );
        }}
      </QueryState>
    </>
  );
}
