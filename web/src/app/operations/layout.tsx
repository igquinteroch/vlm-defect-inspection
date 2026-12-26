"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { useDataMode } from "@/lib/data-mode";
import { usePreferences } from "@/lib/preferences";

/** The plant's side of the product: what operators and quality managers use every day. */
export default function OperationsLayout({ children }: { children: ReactNode }) {
  const { t } = usePreferences();
  const { mode, health } = useDataMode();
  const pathname = usePathname();
  const tabs = [
    { href: "/operations", label: t("Review queue", "Cola de revisión") },
    { href: "/operations/dashboard", label: t("Dashboard", "Indicadores") },
    // New inspections in bulk cost money, so visitors do not get this one.
    ...(mode === "live"
      ? [{ href: "/operations/batch", label: t("Upload a batch", "Subir un lote") }]
      : []),
  ];
  const active = (href: string) =>
    href === "/operations"
      ? pathname === href || pathname.startsWith("/operations/review")
      : pathname.startsWith(href);

  return (
    <>
      <nav
        aria-label={t("Operations", "Operación")}
        className="mb-5 flex flex-wrap gap-x-6 border-b"
      >
        {tabs.map(({ href, label }) => (
          <Link
            key={href}
            href={href}
            aria-current={active(href) ? "page" : undefined}
            className="-mb-px inline-flex min-h-11 items-center border-b-2 border-transparent text-ink-2 hover:text-ink aria-[current=page]:border-action aria-[current=page]:font-medium aria-[current=page]:text-ink"
          >
            {label}
          </Link>
        ))}
      </nav>
      <p role="note" className="mb-6 border-l-[3px] border-mint pl-3 text-sm text-ink-2">
        {mode === "demo" ? (
          <>
            <strong className="font-semibold text-ink">
              {t("Demo data, fictional client.", "Datos de demostración, cliente ficticio.")}
            </strong>{" "}
            {t(
              "The photos and what the AI said are real. The dates and past decisions of operators are simulated.",
              "Las fotos y lo que dijo la IA son reales. Las fechas y las decisiones pasadas de los operadores son simuladas.",
            )}
          </>
        ) : (
          <>
            <strong className="font-semibold text-ink">
              {t("Live data, fictional client.", "Datos en vivo, cliente ficticio.")}
            </strong>{" "}
            {health?.vlm_backend === "mock"
              ? t(
                  "The AI is turned off and replaced by a test program, so new results are not real.",
                  "La IA está apagada y la sustituye un programa de prueba, así que los resultados nuevos no son reales.",
                )
              : t("Each new inspection costs money.", "Cada inspección nueva cuesta dinero.")}
          </>
        )}
      </p>
      {/* A new key drops the screen's state: demo and live boards must never mix. */}
      <div key={mode}>{children}</div>
    </>
  );
}
