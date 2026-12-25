"use client";

import type { ReactNode } from "react";

import { errorText } from "@/lib/errors";
import { usePreferences } from "@/lib/preferences";

import { Button, Notice } from "./ui";

/** Loading and error states shared by every screen that reads data. */
export function QueryState<T>({
  query,
  children,
}: {
  query: { data?: T; error?: string; loading: boolean; reload: () => void };
  children: (data: T) => ReactNode;
}) {
  const { t } = usePreferences();
  if (query.error && !query.loading) {
    return (
      <Notice tone="error" title={t("This could not be loaded", "No se pudo cargar")}>
        <p>{errorText(query.error, t)}</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <Button variant="secondary" onClick={query.reload}>
            {t("Try again", "Reintentar")}
          </Button>
        </div>
      </Notice>
    );
  }
  if (query.data === undefined) {
    return (
      <p role="status" className="py-10 text-ink-2">
        {t("Loading…", "Cargando…")}
      </p>
    );
  }
  return (
    <div aria-busy={query.loading} className={query.loading ? "opacity-60" : undefined}>
      {children(query.data)}
    </div>
  );
}
