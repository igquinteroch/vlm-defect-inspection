"use client";

import { useCallback, useState } from "react";

import { AdminAccess } from "@/components/admin-access";
import { LinePicker } from "@/components/line-picker";
import { QueryState } from "@/components/query-state";
import { Notice, PageHeader } from "@/components/ui";
import type { ProductLine } from "@/lib/api/types";
import { useDataMode } from "@/lib/data-mode";
import { usePreferences } from "@/lib/preferences";
import { useQuery } from "@/lib/use-query";

import { LineForm } from "./line-form";
import { References } from "./references";

export function SettingsScreen() {
  const { t } = usePreferences();
  const { mode, source, backend } = useDataMode();
  const query = useQuery(useCallback(() => source.lines(), [source]));
  const [chosen, setChosen] = useState<string | null>(null);
  const [changed, setChanged] = useState<Record<string, ProductLine>>({});

  if (mode === "demo") {
    return (
      <>
        <PageHeader
          title={t("Settings of each board model", "Configuración de cada modelo de placa")}
        >
          {t(
            "How each model of board is inspected, which defects are looked for, and the photos of good boards to compare with.",
            "Cómo se inspecciona cada modelo de placa, qué defectos se buscan y las fotos de placas buenas para comparar.",
          )}
        </PageHeader>
        {backend === "online" ? (
          <AdminAccess title={t("For administrators", "Para administradores")}>
            {t(
              "Changing the settings affects everybody who uses this demo. Anyone can read them in How it was evaluated.",
              "Cambiar los ajustes afecta a todos los que usan esta demo. Cualquiera puede leerlos en Cómo se evaluó.",
            )}
          </AdminAccess>
        ) : (
          <p role="status" className="text-ink-2">
            {backend === "offline"
              ? t(
                  "The live system is off, and the settings need it. Reload the page to try again.",
                  "El sistema en vivo está apagado y la configuración lo necesita. Recarga la página para reintentar.",
                )
              : t("Starting the live system…", "Encendiendo el sistema en vivo…")}
          </p>
        )}
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={t("Settings of each board model", "Configuración de cada modelo de placa")}
      >
        {t(
          "How each model of board is inspected, which defects are looked for, and the photos of good boards to compare with.",
          "Cómo se inspecciona cada modelo de placa, qué defectos se buscan y las fotos de placas buenas para comparar.",
        )}
      </PageHeader>
      <QueryState query={query}>
        {(loaded) => {
          const lines = loaded.map((l) => changed[l.id] ?? l);
          const line = lines.find((l) => l.id === chosen) ?? lines[0];
          if (!line)
            return (
              <p>{t("There are no product lines yet.", "Todavía no hay líneas de producto.")}</p>
            );
          const onChange = (next: ProductLine) =>
            setChanged((all) => ({ ...all, [next.id]: next }));
          return (
            <div className="space-y-6">
              <LinePicker lines={lines.map((l) => l.id)} value={line.id} onChange={setChosen} />
              <Notice
                title={t(
                  "Changes apply to the next inspections",
                  "Los cambios se aplican a las próximas inspecciones",
                )}
              >
                {t(
                  "Past inspections keep the configuration they ran with. The published results describe the original configuration, not one you edit here.",
                  "Las inspecciones pasadas conservan la configuración que usaron. Los resultados publicados describen la configuración original, no la que edites aquí.",
                )}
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
